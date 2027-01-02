import test from "node:test";
import assert from "node:assert/strict";
import { poll } from "./poll.mjs";
const t = 1797650000;
const batch = (reports = [], checkedAt=t) => async () =>
  Response.json({reports, checkedAt, incomplete:false});

test("読み取り専用・本文なし・転送禁止", async () => {
  const {summary} = await poll({},t,"dummy",async (url,options)=>{
    assert.equal(options.method,"GET");
    assert.equal(options.redirect,"error");
    assert.equal(options.headers.Authorization,"Bearer dummy");
    assert.equal(url.search,"?view=recent&h=0.25");
    return batch()();
  });
  assert.equal(summary.event,"ok");
});
test("同じ番号は一度だけ集計し、本文・鍵・個人情報を残さない", async () => {
  const r={id:"xyz",t,text:"private",nm:"private"};
  const a=await poll({},t,"dummy",batch([r,r]));
  assert.equal(a.summary.count,1);
  assert.doesNotMatch(JSON.stringify(a),/private|dummy/);
  const b=await poll(a.state,t+300,"dummy",batch([r],t+300));
  assert.equal(b.summary.count,0);
});
test("失敗2回で警告し、復旧後は未取得の分をまとめて確認",async()=>{
  let state={success:t};
  for(let n=1;n<=3;n++){
    const a=await poll(state,t+300*n,"dummy",async()=>new Response("",{status:503}));
    assert.equal(a.summary.event,n===2?"alert":"failed");
    state=a.state;
    assert.equal(state.success,t);
  }
  const a=await poll(state,t+1200,"dummy",async url=>{
    assert.ok(Number(url.searchParams.get("h"))*3600>=1320);
    return batch([{id:"x",t:t+500}],t+1200)();
  });
  assert.equal(a.summary.event,"recovered");
  assert.equal(a.summary.missed,true);
  assert.equal(a.summary.count,1);
});
test("鍵なし・空白72時間で取得を中止",async()=>{
  let calls=0;
  const request=async()=>{ calls++; };
  for(const [prev,key] of [[{},null],[{success:t-259200},"dummy"]]){
    assert.equal((await poll(prev,t,key,request)).summary.failures,1);
  }
  assert.equal(calls,0);
});
test("旧形式、時刻異常、上限超過、通信失敗を新着なしと扱わない",async()=>{
  for(const req of [async()=>new Response("invalid"),batch([],t-120),
    async()=>Response.json({incomplete:true}),batch([{id:"!",t}]),
    async()=>{throw new Error("private")}]) {
    const a=await poll({success:t-300},t,"dummy",req);
    assert.equal(a.summary.event,"failed");
    assert.equal(a.state.success,t-300);
    assert.doesNotMatch(JSON.stringify(a),/private/);
  }
});
