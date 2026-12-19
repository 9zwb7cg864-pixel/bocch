const {Response,Miniflare,convertV4MiniflareOptions}=require("miniflare");
const {buildSync}=require("esbuild");
const assert=require("node:assert/strict");
(async()=>{
 const source=buildSync({entryPoints:["monitor/worker.mjs"],bundle:true,write:false,format:"esm",external:["cloudflare:workers"]}).outputFiles[0].text;
 const script=source.replace(/https:\/\/[^"\s]+\/rpread/g,"https://fixture.invalid/rpread");
 assert(!script.includes("workers.dev"));
 let calls=0;
 const now=Math.floor(Date.now()/1000);
 const mf=new Miniflare(convertV4MiniflareOptions({workers:[{
  name:"monitor",modules:true,script,compatibilityDate:"2026-12-01",compatibilityFlags:["fetch_redirect_error"],
  bindings:{ENABLED:"true",REPORT_READ_KEY:"fixture-only"},
  durableObjects:{MONITOR:{className:"ReportMonitor",useSQLite:true}},
  outboundService:async req=>{
   assert.equal(new URL(req.url).hostname,"fixture.invalid");
   assert.equal(req.headers.get("authorization"),"Bearer fixture-only");
   assert.equal(new URL(req.url).searchParams.get("view"),"recent");
   calls++;console.log("Mock endpoint called",calls);
   return Response.json({incomplete:false,checkedAt:Math.floor(Date.now()/1000),reports:[{id:"sample",t:now}]});
  }
 }]}));
 try {
  const worker=await mf.getWorker("monitor");
  const start=Math.floor(now/300)*300000;
  const first=Date.now();
  for(const offset of [0,0,300000]){
   if(offset>0){
     console.log("Waiting for the next 5-minute interval");
     await new Promise(resolve=>setTimeout(resolve,300000));
     assert.ok(Date.now()-first>=300000);
     console.log("Elapsed milliseconds",Date.now()-first);
   }
   const result=await worker.scheduled({scheduledTime:start+offset,cron:"*/5 * * * *"});
   assert.equal(result.outcome,"ok");
  }
  assert.equal(calls,2);
  console.log("PASS: three scheduled events, two fixture reads");
 }finally{await mf.dispose()}
})().catch(e=>{console.error(e);process.exitCode=1});
