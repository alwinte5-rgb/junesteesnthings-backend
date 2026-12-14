import http from 'node:http';
globalThis.Bun={env:process.env,serve({fetch}){
 http.createServer(async(req,res)=>{
 const response=await fetch(new Request('http://localhost'+req.url,{method:req.method,headers:req.headers,...(req.method==='POST'?{body:req,duplex:'half'}:{})}),{requestIP:()=>({address:'local'})});
 res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 }).listen(3281,'127.0.0.1')
}};
await import('./game.ts')
