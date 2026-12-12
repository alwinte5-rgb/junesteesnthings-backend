'use strict';
const crypto=require('node:crypto');
const folder='1EQ_kMN9_oFQ9G4r00SEh3_iX-VbYrnME';
const drive='https://www.googleapis.com/drive/v3/files';
const max=10*1024*1024;
const types=new Set(['image/jpeg','image/png','image/webp']);
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
function eligible(files) {
  const seen=new Set();
  return files.filter(f=>{
    if (!f.parents?.includes(folder) || f.trashed!==false || !types.has(f.mimeType) ||
        !/^[a-zA-Z0-9_-]+$/.test(f.id) || !/^[a-f0-9]{32}$/.test(f.md5Checksum) ||
        !(+f.size>0 && +f.size<=max) || seen.has(f.md5Checksum)) return false;
    seen.add(f.md5Checksum);
    return true;
  });
}
function rotation(files,start=0) {
  let cursor=start;
  return (limit=3)=>{
    const take=Math.min(limit,files.length);
    return Array.from({length:take},()=>files[cursor++%files.length]);
  };
}
async function access(env,request,signal) {
  const body=new URLSearchParams({grant_type:'refresh_token',client_id:env.JT_DRIVE_CLIENT_ID,
    client_secret:env.JT_DRIVE_CLIENT_SECRET,refresh_token:env.JT_DRIVE_REFRESH_TOKEN});
  const r=await request('https://oauth2.googleapis.com/token',{method:'POST',body,signal,redirect:'error'});
  if (!r.ok) throw Error('Photo source unavailable');
  const token=(await r.json()).access_token;
  if(!token) throw Error('Photo source unavailable');
  return token;
}
function photoSource({cloudinary,env=process.env,request=fetch}) {
  let offset=0;
  // Cache transformed copies only. Re-read folder membership for each batch.
  const copies=new Map();
  async function batch(count,signal) {
    const token=await access(env,request,signal);
    async function get(url) {
      const response=await request(url,{signal,redirect:'error',headers:{Authorization:'Bearer '+token}});
      if(!response.ok) throw Error('Photo source unavailable');
      return response;
    }
    const all=[];
    let pageToken='';
    do {
      const query=new URLSearchParams({q:"'"+folder+"' in parents and trashed=false and mimeType contains 'image/'",
        orderBy:'modifiedTime desc',pageSize:'1000',fields:'nextPageToken,files(id,parents,trashed,mimeType,size,md5Checksum)',supportsAllDrives:'true',includeItemsFromAllDrives:'true'});
      if(pageToken) query.set('pageToken',pageToken);
      const page=await (await get(drive+'?'+query)).json();
      all.push(...page.files||[]);
      pageToken=page.nextPageToken;
    } while(pageToken && !signal.aborted);
    const files=eligible(all);
    if(!files.length) return {state:'empty',photos:[]};
    const selected=rotation(files,offset)(count);
    offset=(offset+selected.length)%files.length;
    const photos=[];
    async function copy(f) {
      if(copies.has(f.md5Checksum)) return copies.get(f.md5Checksum);
      const r=await get(drive+'/'+f.id+'?alt=media&supportsAllDrives=true');
      if(r.headers.get('content-type')?.split(';')[0]!==f.mimeType) return;
      const chunks=[];
      let size=0;
      for await(const chunk of r.body) {
        size+=chunk.length;
        if(size>+f.size || size>max) throw Error('Photo changed');
        chunks.push(chunk);
      }
      const bytes=Buffer.concat(chunks);
      if(size!==+f.size || crypto.createHash('md5').update(bytes).digest('hex')!==f.md5Checksum) return;
      if(signal.aborted) return;
      const result=await new Promise((resolve,reject)=>cloudinary.uploader.upload_stream({
        public_id:'jtees/email-approved/'+hash(bytes),resource_type:'image',format:'jpg',overwrite:false,
        transformation:[{width:560,height:560,crop:'fill',gravity:'auto',quality:'auto'}]
      },(e,v)=>e?reject(e):resolve(v)).end(bytes));
      if(!/^https:\/\/res\.cloudinary\.com\/[a-zA-Z0-9_-]+\/image\/upload\//.test(result?.secure_url)) return;
      const photo={url:result.secure_url,alt:'Custom work by June’s Tees & Things'};
      if(copies.size>=500) copies.delete(copies.keys().next().value);
      copies.set(f.md5Checksum,photo);
      return photo;
    }
    const queue=selected.slice();
    await Promise.all(Array.from({length:3},async()=>{
      while(queue.length && !signal.aborted) {
        const f=queue.shift();
        try { const photo=await copy(f); if(photo) photos.push(photo); } catch { /* Omit failed images. */ }
      }
    }));
    return {state:photos.length?'ready':'unavailable',photos};
  }
  return async function load(count=3) {
    if(!env.JT_DRIVE_REFRESH_TOKEN && !env.JT_DRIVE_CLIENT_ID && !env.JT_DRIVE_CLIENT_SECRET) return {state:'unconfigured',photos:null};
    const controller=new AbortController();
    let timer;
    try {
      return await Promise.race([batch(count,controller.signal),new Promise((_,reject)=>{
        timer=setTimeout(()=>{controller.abort();reject(Error('Photo timeout'));},count>3?12000:2500);
      })]);
    } catch {return {state:'unavailable',photos:[]};}
    finally {clearTimeout(timer);}
  };
}
module.exports={photoSource,rotation,eligible,folder};
