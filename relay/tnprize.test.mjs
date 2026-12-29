import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { ssAcct, ssTournamentAlarm } from "./ss_acct.js";
import { prizePlan, feeNeed, PRIZE_CAP } from "./tournament.js";

function fixture() {
  const rows = new Map(); let tail = Promise.resolve(), now = Date.parse("2026-12-29T12:00:00+09:00")/1000, alarm, fail;
  const storage = {
    async get(k) { return structuredClone(rows.get(k)); },
    async put(k,v) { if (fail && k.startsWith(fail)) { fail = null; throw Error("write"); } rows.set(k, structuredClone(v)); },
    async delete(k) { return rows.delete(k); },
    async list({prefix, reverse, limit}) { const ks=[...rows.keys()].filter(k=>k.startsWith(prefix)).sort(); if (reverse) ks.reverse(); return new Map(ks.slice(0,limit).map(k=>[k,structuredClone(rows.get(k))])); },
    async setAlarm(n) { alarm = n; }, async getAlarm() { return alarm; },
    transaction(fn) { const p = tail.then(async()=>{ const copy=new Map(rows), old=alarm; try { return await fn(storage); } catch(e) { rows.clear(); for (const [k,v] of copy) rows.set(k,v); alarm=old; throw e; } }); tail=p.catch(()=>{}); return p; }
  };
  const code = crypto.randomUUID(), obj = {ctx:{storage},env:{OWNER_HASH:createHash("sha256").update("ss-owner:"+code).digest("hex")}};
  const post = async (action,data,cc="JP") => (await ssAcct(obj,new Request("https://local.invalid/",{method:"POST",headers:{"X-CC":cc},body:JSON.stringify(data)}),{},action,now)).json();
  let c = 0;
  async function user({gem=600,gp=0,gy=0,lv=12,age=10}={}) {
    const {id,sec} = await post("new",{}), a = rows.get("a:"+id), fid = String(10000000+c++);
    Object.assign(a,{t:now-age*86400,gem,gp,gy,rt:1000,drt:1000,nm:"選手"+c,p:{"ss-prof":JSON.stringify({fid,lv})}}); rows.set("fx:"+fid,id);
    const call = (action,b={},cc) => post(action,{id,sec,...(b.id ? {aid:id} : {}),...b},cc);
    return {id,call,acc:()=>rows.get("a:"+id),
      mk:(o={},cc)=>call("tnmk",{bv:1,n:"賞品つき",cap:8,min:8,sg:1,fixed:1,fee:400,t0:now+60,seed:0,third:1,...o},cc)};
  }
  rows.set("tnMode",2); rows.set("tnPrize",1);
  return {rows,user,post,code,now:()=>now,tick:s=>now+=s,fail:k=>fail=k,run:async()=>{ alarm=null; await ssTournamentAlarm(storage,now,obj.env); }};
}
// 呼ばれている試合を全部進める。lose＝必ず負ける人、gone＝来ない人
async function playAll(f,id,us,{gone=[],win}={}) {
  const by = k => us.find(u=>u.k===k);
  for (let i=0;i<30;i++) { let moved=0;
    const t = f.rows.get("tn:"+id); if (t.st!=="live") return t;
    for (const m of t.matches.filter(m=>m.round===t.round && m.win==null)) {
      const ps=[t.teams[m.a][0],t.teams[m.b][0]].map(by).filter(u=>!gone.includes(u)); if (ps.length<2) continue;
      await ps[0].call("tnready",{id,bv:1}); const r=await ps[1].call("tnready",{id,bv:1}); if (!r.m) continue;
      const w = win && ps.includes(win) ? win : ps[0];
      for (const u of ps) await u.call("tnres",{id,gi:r.m.gi,win:u===w,pts:u===w?[11,3]:[3,11]}); moved=1;
    }
    f.tick(moved?20:310); await f.run();
  }
  return f.rows.get("tn:"+id);
}
async function open(f,n,o={},hostOpt={}) {
  const h = await f.user({gem:6000,...hostOpt}), r = await h.mk(o); assert.ok(r.id, JSON.stringify(r));
  const us=[]; if (o.play) us.push(h);
  while (us.length<n) { const u=await f.user(); assert.equal((await u.call("tnjoin",{id:r.id,bv:1})).ok,1); us.push(u); }
  for (const u of us) u.k=(await u.call("tnget",{id:r.id})).me;
  return {h,us,id:r.id};
}

test("配る枚数：全部の組み合わせで合計が6割以内、1人25枚まで、上の順位ほど多い",()=>{
  for (let fee=100;fee<=5000;fee+=100) for (let n=feeNeed(fee);n<=32;n++) {
    const p=prizePlan(fee,n), sum=p.reduce((a,b)=>a+b,0);
    assert.equal(sum,Math.floor(fee*15/1000),fee+"/"+n); assert.ok(sum*40<=fee*.6+1e-9);
    assert.ok(p.every((x,i)=>x<=PRIZE_CAP && (!i || x<=p[i-1])),fee+"/"+n+":"+p);
  }
  assert.deepEqual(prizePlan(1000,16),[8,5,1,1]); assert.deepEqual(prizePlan(1000,7),[]); assert.deepEqual(prizePlan(0,32),[]);
});

test("開けない時：閉じている・日本以外・ジェム不足・低レベル・始めたばかり・そろえない・人数不足。どれも引かない",async()=>{
  const f=fixture(), h=await f.user({gem:6000});
  for (const [o,e,cc] of [[{},"feeoff","US"],[{fee:150},"fee"],[{fee:5100},"fee"],[{fee:-100},"fee"],[{fixed:0},"feeset"],[{sg:0},"feeset"],
    [{min:4},"feemin"],[{fee:2100,cap:8,min:8},"feemin"],[{fee:3600,cap:16,min:16},"feemin"],[{kit:{ch:"hotdog"}},"kit"],[{kit:{rk:-1}},"kit"],[{kit:[]},"kit"]])
    assert.equal((await h.mk(o,cc)).err,e,JSON.stringify(o));
  assert.equal((await f.post("otnsw",{code:f.code,pz:0})).pz,0); assert.equal((await h.mk()).err,"feeoff"); assert.equal((await h.call("tnls",{})).fee,0); assert.equal((await f.post("otnsw",{code:f.code,pz:1})).pz,1);
  assert.equal((await h.call("tnls",{})).fee,1); assert.equal((await h.call("tnls",{},"US")).fee,0);
  assert.equal(h.acc().gem,6000);
  assert.equal((await (await f.user({gem:399})).mk()).err,"gem");
  assert.equal((await (await f.user({lv:9})).mk()).err,"feelv");
  assert.equal((await (await f.user({age:2})).mk()).err,"feelv");
  assert.ok((await h.mk({kit:{ch:"frank",rk:12,sh:3,gt:2,it:1,so:"sal"}})).id); assert.equal(h.acc().gem,5600);
});

test("優勝まで：券は1回だけ、開いた人には出ない、参加した人のジェムは動かない",async()=>{
  const f=fixture(), {h,us,id}=await open(f,8,{fee:1000});
  assert.equal(h.acc().gem,5000);
  f.tick(60); await f.run();
  assert.equal((await h.call("tnstop",{id})).err,"fee");
  const t=await playAll(f,id,us); assert.equal(t.st,"done");
  assert.deepEqual(t.award.map(x=>[x.place,x.n,x.ok]),[[1,10,1],[2,5,1]]);
  assert.equal(us.reduce((a,u)=>a+(u.acc().ctk1|0),0),15); assert.ok(us.every(u=>u.acc().gem===600)); assert.equal(h.acc().gem,5000);
  await f.run(); await h.call("tnstop",{id}); assert.equal(us.reduce((a,u)=>a+(u.acc().ctk1|0),0),15);
  assert.equal((await us[0].call("tnget",{id})).award.length,2);
});

test("開いた人が優勝しても券は出ない。ほかの人へも回さない",async()=>{
  const f=fixture(), {h,us,id}=await open(f,8,{play:1,fee:1000}); f.tick(60); await f.run();
  const t=await playAll(f,id,us,{win:h}); assert.equal(t.award[0].why,"host"); assert.equal(h.acc().ctk1|0,0);
  assert.equal(us.reduce((a,u)=>a+(u.acc().ctk1|0),0),5);
});

test("返金：人数が足りない・受付中に止めた・運営が止めた。有償と無償の内訳のまま1回だけ",async()=>{
  for (const how of ["few","host","ops"]) {
    const f=fixture(), {h,id}=await open(f,how==="ops"?8:3,{fee:500},{gem:700,gp:500,gy:900});
    assert.deepEqual([h.acc().gem,h.acc().gp],[200,200],how);
    if (how==="host") assert.equal((await h.call("tnstop",{id})).ok,1);
    else { f.tick(60); await f.run(); }
    if (how==="ops") assert.equal((await f.post("tnstop",{tn:id,id,code:f.code})).ok,1);
    assert.deepEqual([h.acc().gem,h.acc().gp,Math.round(h.acc().gy)],[700,500,900],how);
    await f.run(); await h.call("tnstop",{id}); assert.equal(h.acc().gem,700);
  }
});

test("打った人が8人に届かなければ、賞品なしで全額返す",async()=>{
  const f=fixture(), {h,us,id}=await open(f,8,{fee:1000}); f.tick(60); await f.run();
  const t=await playAll(f,id,us,{gone:[us[0]]}); assert.equal(t.st,"done"); assert.equal(t.award,undefined); assert.equal(h.acc().gem,6000);
  assert.equal(us.reduce((a,u)=>a+(u.acc().ctk1|0),0),0);
});

test("書き込みに失敗したら、引き落としも配布も丸ごと戻り、やり直しで1回だけ",async()=>{
  const f=fixture(), h=await f.user({gem:6000}); f.fail("tnList:"); await assert.rejects(h.mk()); assert.equal(h.acc().gem,6000);
  const {us,id}=await open(f,8,{fee:1000}); f.tick(60); await f.run();
  for (let i=0;i<3;i++) { if (i===2) f.fail("tnHistory:"); try { await playAll(f,id,us); } catch (e) {} }
  await playAll(f,id,us); assert.equal(us.reduce((a,u)=>a+(u.acc().ctk1|0),0),15);
});

test("賞品つきでは、開いた人は勝ち負けを決められない",async()=>{
  const f=fixture(), {h,id}=await open(f,8,{}); f.tick(60); await f.run();
  const m=f.rows.get("tn:"+id).matches[0]; assert.equal((await h.call("tnfix",{id,match:m.id,win:m.a})).err,"fee");
});

test("1回券で衣装ガチャを1回引ける。券がなければ引けず、ジェムも減らない",async()=>{
  const f=fixture(), u=await f.user(); const a=u.acc(); a.ctk1=1;
  const r=await u.call("cosga",{ch:"sausage",n:1,tk1:1,rq:"q1"}); assert.equal(r.got?.length,1,JSON.stringify(r).slice(0,200)); assert.equal(r.ctk1,0); assert.equal(u.acc().gem,600);
  assert.equal((await u.call("cosga",{ch:"sausage",n:1,tk1:1,rq:"q1"})).got.length,1);
  assert.equal((await u.call("cosga",{ch:"sausage",n:1,tk1:1,rq:"q2"})).err,"tk"); assert.equal(u.acc().gem,600);
});
