import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {registerHooks} from "node:module";
import {sales,ingest,record} from "./business.js";
import {ssAcct,settle} from "./ss_acct.js";
const hook=registerHooks({resolve(s,c,n){return s==="cloudflare:workers"?{shortCircuit:true,url:"data:text/javascript,export class DurableObject {}"}:n(s,c);}});
const {Topic}=await import("./worker.js");
hook.deregister();
function fixture(){
  const map=new Map();
  const st={
    get:async k=>structuredClone(Array.isArray(k)?new Map(k.filter(i=>map.has(i)).map(i=>[i,map.get(i)])):map.get(k)),
    put:async(k,v)=>typeof k==="string"?map.set(k,structuredClone(v)):Object.entries(structuredClone(k)).forEach(([i,x])=>map.set(i,x)),
    list:async({prefix,startAfter="",limit})=>new Map([...map].filter(([k])=>k.startsWith(prefix)&&k>startAfter).sort().slice(0,limit)),
    transaction:async f=>f(st),delete:async k=>map.delete(k)
  };
  const hash=s=>createHash("sha256").update(s).digest("hex");
  const obj=Object.assign(Object.create(Topic.prototype),{ctx:{storage:st},env:{OWNER_HASH:hash("ss-owner:sample"),STATS_HASH:hash("sample")}});
  const call=async b=>ssAcct(obj,new Request("https://relay/ss-v1-acct/obusiness",{method:"POST",body:JSON.stringify(b)}),{},"obusiness",1797462000);
  return {obj,st,call};
}
test("認証・台帳の競合・全購入のページング",async()=>{
  const {call,st,obj}=fixture();
  assert.equal((await call({code:"wrong",edit:{threshold:1}})).status,401);
  assert.equal(await st.get("biz:book"),undefined);
  assert.equal((await obj.statView(new Request("https://relay/ss-v1-stats/view?business"),{})).status,401);
  const b={code:"sample",rev:0,edit:{threshold:21}};
  assert.ok((await (await call(b)).json()).ok);
  assert.ok((await (await call(b)).json()).error);
  for(let i=0;i<129;i++)await st.put("e:iap:"+i,{t:1797462000,id:"private",sb:0,pack:"p120",yen:120});
  const read=async()=> (await call({code:"sample",ranges:[["2026-01-01","2026-12-31"]]})).json();
  assert.equal((await read()).pending,true);
  const data=await read();
  assert.equal(data.total.amount,129*120);assert.equal(data.total.payers,1);
  assert.ok(!JSON.stringify(data).includes("private"));
});
test("決済済み台帳との照合・同一人物の複数決済と通知再送・試験除外",async()=>{
  const {st}=fixture(),id="account";
  await st.put("a:"+id,{id,age:"adult",gem:0});
  for(const key of ["cs:1","cs:1","cs:2"])await settle(st,1797462000,{id,key,pack:"p120",live:true});
  const index=new Map();
  for(const [k,v] of await st.list({prefix:"e:",limit:100}))ingest(index,k,v);
  ingest(index,"e:iap:3",{id,t:1797462000,sb:1,pack:"p120",yen:120});
  ingest(index,"e:old",{id,t:1797462000,pack:"p120",yen:120});
  const s=sales(index,[["2026-01-01","2026-12-31"]]);
  assert.equal(s.total.amount,(await st.get("a:"+id)).spent);
  assert.equal(s.total.amount,240);assert.equal(s.total.count,2);assert.equal(s.total.initial,120);
  assert.equal(s.total.newPay,1);assert.equal(s.periods[0].second,1);assert.equal(s.unknown,1);
  assert.equal(sales(index,[],[id]).total.count,0);
  assert.equal(record({kind:"その他",day:"2026-02-31",yen:4}),undefined);
});
test("JST日跨ぎと同一端末登録・対人二重報告",async t=>{
  const {obj,st}=fixture();
  t.mock.timers.enable({apis:["Date"],now:Date.parse("2026-10-01T14:59:59Z")});
  const hit=(d,b)=>obj.statHit(new Request("https://relay/ss-v1-stats/hit",{method:"POST",body:JSON.stringify({d,match:"abcd1234",m:"rand",...b})}),{},true);
  for(const d of ["device001","device002"])await hit(d,{start:1});
  await hit("device001",{start:1,u:"a".repeat(16)});
  t.mock.timers.tick(2000);
  await hit("device001",{finish:1,g:1});await hit("device001",{finish:1,g:1});await hit("device002",{finish:1,g:0});
  const v=await st.get("day:2026-10-02");
  assert.equal(v.entries,2);assert.equal(v.games,1);assert.equal(v.active,undefined);
  assert.equal((await st.get("day:2026-10-01")).active,2);
  await hit("device001",{start:1,match:"abcd1235"});
  const {groups,...co}=await st.get("playco:2026-10-01");
  assert.deepEqual(groups["環境/Web"],{0:2,1:1});
  assert.deepEqual(co,{0:2,1:1,last:{0:1,1:1}});
});
test("利用状況は、利用状況のパスワードでも持ち主の合言葉でも開ける（bocch 側は今までどおり）",async()=>{
  const {obj}=fixture();
  const hash=s=>createHash("sha256").update(s).digest("hex");
  obj.env={OWNER_HASH:hash("ss-owner:ownerword"),STATS_HASH:hash("statsword")};
  const view=(path,pass)=>obj.statView(new Request("https://relay/"+path,{headers:{"X-Pass":pass}}),{}).then(r=>r.status);
  assert.equal(await view("ss-v1-stats/view","statsword"),200);
  assert.equal(await view("ss-v1-stats/view","ownerword"),200);
  assert.equal(await view("ss-v1-stats/view"," OwnerWord "),200);   // 持ち主の合言葉は、ほかの持ち主の画面と同じく前後の空白と大文字小文字を気にしない
  assert.equal(await view("ss-v1-stats/view","nope-nope"),401);
  assert.equal(await view("bocch-v1-stats/view","ownerword"),401);
  assert.equal(await view("bocch-v1-stats/view","statsword"),200);
});
