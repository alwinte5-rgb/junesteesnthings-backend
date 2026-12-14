const {registerGames}=require('../../tools/lib/games');
const routes={};
const app={get:(path,...f)=>routes.GET=Object.assign(routes.GET||{},{[path]:f}),post:(path,...f)=>routes.POST=Object.assign(routes.POST||{},{[path]:f})};
let state,actor;
const db={release(){},async query(sql,args){
if(sql.startsWith('UPDATE'))state=JSON.parse(args[1]);
return {rows:state?[{value:state}]:[]}
}};
registerGames(app,{pool:{connect:async()=>db},currentActor:()=>actor,requireAdmin:(q,r,n)=>n(),clientIp:()=>1,fromAnotherSite:()=>false});
(async()=>{for await(const line of require('readline').createInterface({input:process.stdin})){
const {method,path,headers,body,kind}=JSON.parse(line);
actor={kind};let status=200,content='',h={};
const req={method,body,get:k=>headers[k],is:()=>true},res={
set:o=>Object.assign(h,o),type(t){h['Content-Type']=({html:'text/html',css:'text/css',js:'text/javascript'})[t]+'; charset=utf-8';return this},
status(n){status=n;return this},json(o){content=JSON.stringify(o);h['Content-Type']='application/json'},send(s){content=s}};
let queue=[...routes[method][path]];
const next=()=>queue.shift()(req,res,next);await next();
console.log(JSON.stringify({status,body:content,headers:h,state}));
}})();
