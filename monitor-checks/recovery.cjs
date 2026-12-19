// Offline integration of the scheduled Worker and the read-only report selector.
const {Response,Miniflare,convertV4MiniflareOptions}=require("miniflare");
const {buildSync}=require("esbuild");
const assert=require("node:assert/strict");
const fs=require("node:fs");
(async()=>{
 const {reportReadKey,recentReports}=await import("../fixture-reader/relay/report_read.mjs");
 const config=fs.readFileSync("monitor/wrangler.toml","utf8");
 const setting=name=>JSON.parse(config.match(new RegExp("^"+name+" = (.+)$","m"))[1]);
 const source=buildSync({entryPoints:["monitor/worker.mjs"],bundle:true,write:false,format:"esm",external:["cloudflare:workers"]}).outputFiles[0].text;
 const script=source.replace(/https:\/\/[^"\s]+\/rpread/g,"https://fixture.invalid/rpread");
 assert(!script.includes("workers.dev"));
 let calls=0;
 const now=Math.floor(Date.now()/1000);
 const key="fixture-only";
 const mf=new Miniflare(convertV4MiniflareOptions({workers:[{
  name:"monitor",modules:true,script,compatibilityDate:setting("compatibility_date"),
  compatibilityFlags:setting("compatibility_flags"),
  bindings:{ENABLED:"true",REPORT_READ_KEY:key},
  durableObjects:{MONITOR:{className:"ReportMonitor",useSQLite:true}},
  outboundService:async req=>{
   const u=new URL(req.url);
   assert.equal(u.hostname,"fixture.invalid");
   assert.equal(req.method,"GET");
   assert.equal(reportReadKey(req),key);
   assert.equal(u.searchParams.get("view"),"recent");
   assert.equal(u.searchParams.has("text"),false);
   assert.equal(u.searchParams.has("k"),false);
   calls++;
   if(calls===2 || calls===3) return new Response(null,{status:503});
   const count=calls===1?1:calls===6?101:2;
   const st={list:async({start,end,limit})=>{
     const rows=new Map();
     for(let i=0;i<count;i++) {
       const id=now.toString(36)+String(i).padStart(4,"0");
       if("bug:"+id>=start && "bug:"+id<end && rows.size<limit)
         rows.set("bug:"+id,{id,t:now,txt:"dummy-body",nm:"dummy-name"});
     }
     return rows;
   }};
   const data=await recentReports(st,Math.floor(Date.now()/1000),Number(u.searchParams.get("h")),false);
   assert.doesNotMatch(JSON.stringify(data),/dummy-/);
   return Response.json(data);
  }
 }]}));
 try{
  const worker=await mf.getWorker("monitor");
  const start=Math.floor(now/300)*300000;
  for(const [slot,ok] of [[0,true],[1,false],[2,false],[2,true],[3,true],[4,true],[5,false]]){
    const result=await worker.scheduled({scheduledTime:start+slot*300000,cron:"*/5 * * * *"});
    assert.equal(result.outcome,ok?"ok":"exception");
  }
  assert.equal(calls,6);
  console.log("PASS: outage, replay, recovery, overflow");
 }finally{await mf.dispose()}
})().catch(e=>{console.error(e);process.exitCode=1});
