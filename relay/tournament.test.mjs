import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { ssAcct, ssTournamentAlarm } from "./ss_acct.js";

function fixture() {
  const rows = new Map(), stats = { reads:0, writes:0, scans:0 };
  let tail = Promise.resolve(), now = Date.parse("2026-12-19T12:00:00+09:00")/1000, alarm, fail;
  const storage = {
    async get(k) { stats.reads++; return structuredClone(rows.get(k)); },
    async put(k,v) {
      if (fail && k.startsWith(fail)) { fail = null; throw Error("write"); }
      stats.writes++; rows.set(k, structuredClone(v));
    },
    async delete(k) { stats.writes++; return rows.delete(k); },
    async list({prefix, reverse, limit}) {
      stats.scans++;
      const keys = [...rows.keys()].filter(k => k.startsWith(prefix)).sort();
      if (reverse) keys.reverse();
      return new Map(keys.slice(0,limit).map(k => [k,structuredClone(rows.get(k))]));
    },
    async setAlarm(n) { alarm = n; },
    async getAlarm() { return alarm; },
    transaction(fn) {
      const p = tail.then(async () => {
        const copy = new Map(rows), old = alarm;
        try { return await fn(storage); }
        catch (e) { rows.clear(); for (const [k,v] of copy) rows.set(k,v); alarm = old; throw e; }
      });
      tail = p.catch(() => {});
      return p;
    }
  };
  const code = crypto.randomUUID();
  const obj = {ctx:{storage},env:{OWNER_HASH:createHash("sha256").update("ss-owner:"+code).digest("hex")}};
  async function post(action,data) {
    const req = new Request("https://local.invalid/", {method:"POST", body:JSON.stringify(data)});
    return (await ssAcct(obj,req,{},action,now)).json();
  }
  const users = [];
  async function user(rt=1000, lv=10, drt=rt) {
    rows.has("tnMode") || rows.set("tnMode",2);
    const {id,sec} = await post("new",{});
    const a = rows.get("a:"+id), fid = String(10000000+users.length);
    Object.assign(a,{t:now-10*86400,gem:600,gp:0,gy:0,rt,drt,nm:"選手"+users.length,p:{"ss-prof":JSON.stringify({fid,lv})}});
    rows.set("fx:"+fid,id);
    const call = (action,b={}) => post(action,{id,sec,...(b.id ? {aid:id} : {}),...b});
    const u = {call,id,fid,account:()=>rows.get("a:"+id), gem:()=>u.account().gem,
      mk:(opts={})=>call("tnmk",{bv:1,n:"大会",cap:4,...(opts.pz>0&&{min:4}),t0:now+60,seed:1,...opts}).then(r=>{ if (r.id && opts.pz>0 && !opts.min) rows.get("tn:"+r.id).min=2; return r; }),
      join:(id,b={})=>call("tnjoin",{id,bv:1,...b}), get:id=>call("tnget",{id}),
      ready:id=>call("tnready",{id,bv:1}), res:(id,gi,win,pts=win?[11,2]:[2,11])=>call("tnres",{id,gi,win,pts})};
    users.push(u);
    return u;
  }
  async function start(opts={}, n=4) {
    const h = await user(), {id} = await h.mk(opts);
    assert.ok(id);
    const ps = [];
    for (let i=0;i<n;i++) {
      const u = await user(1500-i);
      assert.equal((await u.join(id)).ok,1);
      ps.push(u);
    }
    now+=60;
    return {h,id,ps};
  }
  return {env:obj.env,storage,rows,stats,user,start,code,now,post,tick:s=>now+=s,fail:k=>fail=k,
    run:async()=>{ assert.ok(alarm && alarm<=now*1000); alarm=null; await ssTournamentAlarm(storage,now,obj.env); }};
}

async function room(id,...ps) {
  for (const u of ps.slice(0,-1)) assert.deepEqual(await u.ready(id),{w:1});
  const {m} = await ps.at(-1).ready(id);
  assert.ok(m);
  const all = await Promise.all(ps.map(u=>u.ready(id)));
  assert.ok(all.every(x=>x.m.code===m.code && x.m.gi===m.gi));
  assert.equal(all.filter(x=>x.m.host).length,1);
  return m;
}
async function play(id,a,b) {
  const {gi} = await room(id,a,b);
  assert.equal((await a.res(id,gi,true)).ok,1);
  assert.equal((await b.res(id,gi,false)).ok,1);
  return gi;
}

test("設定・受付・上限・認証・日本時間0時・待合室の読み取り",async()=>{
  const f=fixture(), h=await f.user(), a=await f.user(), b=await f.user(1201);
  for (const opts of [{cap:33},{min:1},{n:"大会".repeat(11)},{ds:"あ".repeat(201)},{pw:"短"},
      {pz:501},{pz:-1},{split:[80,10]},{split:[60,30,10]},{bo:[3]},{wait:11},{deadlines:[f.now]}])
    assert.ok((await h.mk(opts)).err);
  const pw=crypto.randomUUID().slice(0,8);
  const {id}=await h.mk({pw,rtMax:1200,pz:500,fixed:1});
  assert.equal(h.gem(),100);
  assert.equal((await h.mk()).err,"daily");
  assert.equal((await h.join(id,{pw})).err,"host");
  assert.equal((await a.join(id)).err,"pw");
  assert.equal((await b.join(id,{pw})).err,"rate");
  assert.equal((await a.join(id,{pw})).ok,1);
  assert.ok((await a.join(id,{pw})).err);
  assert.equal((await a.call("tnleave",{id})).ok,1);
  for(let i=0;i<4;i++) assert.equal((await (await f.user()).join(id,{pw})).ok,1);
  assert.equal((await a.join(id,{pw})).err,"full");
  const before={...f.stats};
  const t=await a.call("tnget",{tn:id});
  assert.equal(t.cnt,4); assert.equal(t.fixed,1); assert.equal(t.pw,1);
  assert.ok(!JSON.stringify(t).includes(pw) && !JSON.stringify(t).includes(h.id));
  assert.deepEqual(f.stats,{...before,reads:before.reads+2});
  assert.equal((await f.post("tnget",{id,aid:h.id})).err,"auth");
  assert.equal((await h.mk()).err,"daily");
  f.tick(43200);
  assert.equal((await h.mk()).err,"open");
  await f.post("tnstop",{id,code:f.code});
  assert.ok((await h.mk()).id);
});

test("作成競合・書き込み失敗の巻き戻し・下限未達を無人で返金",async()=>{
  const f=fixture(), h=await f.user();
  f.fail("tnList:");
  await assert.rejects(h.mk({pz:500}),/write/);
  assert.equal(h.gem(),600);
  const results=await Promise.all([h.mk({pz:500}),h.mk({pz:500})]);
  assert.equal(results.filter(r=>r.id).length,1);
  const {id}=results.find(r=>r.id);
  assert.equal(h.gem(),100);
  f.tick(60); await f.run();
  assert.equal((await h.get(id)).st,"cancel");
  assert.equal(h.gem(),600);
  assert.ok((await h.call("tnstop",{id})).err);
  assert.deepEqual((await f.post("otnlog",{id,code:f.code})).list.map(x=>x.amount),[500,-500]);
  assert.deepEqual((await h.call("tnls")).list,[]);
});

test("公式作成・一覧の順番・検索・停止権限・運営の記録",async()=>{
  const f=fixture(), h=await f.user(), a=await f.user();
  const {id}=await h.mk({pz:100});
  assert.ok((await a.mk({off:1})).err);
  const off=await a.mk({n:"公式",off:1,code:f.code,t0:f.now+100});
  assert.deepEqual((await h.call("tnls")).list.map(x=>x.id),[off.id,id]);
  assert.equal((await a.call("tnls",{q:"公式"})).list.length,1);
  assert.ok((await a.call("tnstop",{id})).err);
  assert.ok((await f.post("otnlog",{id})).err);
  assert.equal((await f.post("tnstop",{id,code:f.code})).ok,1);
  assert.equal((await h.get(id)).st,"stop");
  assert.equal(h.gem(),600);
});

test("シードと不戦勝・期限では来た側、両方不在なら上の側",async()=>{
  const f=fixture(), {id,h,ps}=await f.start({deadlines:[f.now+100,f.now+200]},3);
  const t=await h.get(id);
  assert.equal(t.matches[0].win,0);
  assert.equal(t.teams[0][0],(await ps[0].get(id)).me);
  assert.equal((await ps[2].ready(id)).w,1);
  f.tick(40); await f.run();
  assert.equal((await h.get(id)).matches[1].win,2);
  f.tick(100); await f.run();
  assert.deepEqual((await h.get(id)).ranks,[[0],[2],[1]]);
});

test("2ゲーム先取と再送・レベル不足・精算失敗と再試行・成績や報酬を動かさない",async()=>{
  const f=fixture(), h=await f.user(), a=await f.user(1300), b=await f.user(1200,4);
  const {id}=await h.mk({pz:101,split:[60,40],bo:[1,2]});
  await a.join(id); await b.join(id);
  const other=()=>[...f.rows].filter(([k])=>!k.startsWith("tn")).map(([k,{gem,tng,...v}])=>[k,v]);
  const before=other();
  f.tick(60);
  const gi=await play(id,a,b);
  const m=await room(id,a,b);
  assert.equal(m.gi,gi+1);
  assert.ok((await a.res(id,gi,true)).err);
  for(const op of ["rate","rate2","rstart","rff","lunchStart","xmstart"])
    assert.ok((await a.call(op,{m:m.code,code:m.code,solo:1,win:true})).err);
  await a.res(id,m.gi,true);
  f.fail("tnLog:");
  await assert.rejects(b.res(id,m.gi,false),/write/);
  assert.deepEqual([a.gem(),b.gem(),h.gem()],[600,600,499]);
  await Promise.all([b.res(id,m.gi,false),b.res(id,m.gi,false)]);
  assert.equal((await h.get(id)).st,"done");
  assert.deepEqual([a.gem(),b.gem(),h.gem()],[661,600,539]);
  assert.deepEqual(other(),before);
  assert.ok((await h.call("tnfix",{id,match:1,win:1})).err);
});

test("主催者自身の試合は変更不可。他の試合の訂正は決勝・3位決定戦と通知に反映",async()=>{
  const f=fixture(), h=await f.user(1600), b=await f.user(1500), c=await f.user(1400), d=await f.user();
  const {id}=await h.mk({play:1,third:1,watch:2});
  for (const u of [b,c,d]) await u.join(id);
  f.tick(60);
  await play(id,h,d);
  assert.equal((await h.call("tnfix",{id,match:1,win:3})).err,"self");
  await play(id,b,c);
  assert.ok((await b.call("tnfix",{id,match:2,win:2})).err);
  assert.equal((await h.call("tnfix",{id,match:2,win:2})).ok,1);
  const t=await d.get(id);
  assert.equal(t.matches[1].fixed,1);
  assert.equal(t.changes[0].from,1);
  assert.equal(t.next.third,1);
  assert.ok((await h.ready(id)).err);
  await play(id,b,d);
  assert.ok((await h.call("tnfix",{id,match:2,win:1})).err);
  await play(id,h,c);
  assert.deepEqual((await h.get(id)).ranks,[[0],[2],[1],[3]]);
  const {list}=await f.post("otnlog",{code:f.code});
  assert.equal(list.filter(x=>x.kind==="fix").length,1);
  assert.equal(list.reduce((s,x)=>s+(x.amount||0),0),0);
});

test("食い違いは再試合。切断時は相手の合図を照合して20秒後に判定",async()=>{
  const f=fixture(), {id,h,ps:[a,b]}=await f.start({},2);
  const first=await room(id,a,b);
  await a.res(id,first.gi,true); await b.res(id,first.gi,true);
  const second=await room(id,a,b);
  assert.notEqual(first.code,second.code);
  assert.ok((await a.res(id,first.gi,true)).err);
  await a.res(id,second.gi,true);
  f.tick(20); await f.run();
  const m=await room(id,a,b);
  assert.ok((await f.post("rhb",{m:m.code,id:b.id,s:[1,9]})).err);
  assert.equal((await b.call("rhb",{m:m.code,s:[2,9]})).ok,1);
  await a.res(id,m.gi,true);
  f.tick(19); assert.equal((await h.get(id)).st,"live");
  f.tick(1); await f.run();
  assert.equal((await h.get(id)).matches[0].games[0].reason,"disconnect");
});

test("日時一斉の不戦敗・回戦ごとの呼び出し・主催者停止と再送で一度だけ返す",async()=>{
  const f=fixture(), {h,id,ps:[a,b,c,d]}=await f.start({wait:1,pz:500});
  assert.equal((await d.ready(id)).w,1);
  await play(id,b,c);
  assert.equal((await b.get(id)).next,null);
  f.tick(60); await f.run();
  assert.equal((await a.get(id)).matches[0].win,3);
  assert.equal((await d.get(id)).next.until,f.now+180);
  assert.ok((await d.call("tnleave",{id})).err);
  await Promise.all([f.post("tnstop",{id,code:f.code}),f.post("tnstop",{id,code:f.code})]);
  assert.equal(h.gem(),600);
  assert.equal((await h.get(id)).st,"stop");
});

test("固定ダブルスの相互申込・複のレート・4席と両チームの報告・奇数の賞金",async()=>{
  const f=fixture(), h=await f.user(), a=await f.user(1700,5,1100), b=await f.user(), c=await f.user(), d=await f.user();
  const {id}=await h.mk({sg:0,pair:1,pz:99,rtMax:1200});
  assert.equal((await (await f.user(1000,5,1300)).join(id,{mate:b.fid})).err,"rate");
  assert.ok((await a.join(id,{mate:a.fid})).err);
  assert.equal((await b.join(id,{mate:a.fid,bv:0})).err,"ver");
  for(const [u,v] of [[a,b],[b,a],[c,d],[d,c]]) assert.equal((await u.join(id,{mate:v.fid})).ok,1);
  assert.equal((await h.get(id)).cnt,2);
  f.tick(60);
  const {gi}=await room(id,a,b,c,d);
  await a.res(id,gi,true); await b.res(id,gi,true);
  assert.equal((await h.get(id)).st,"live");
  await d.res(id,gi,false);
  assert.deepEqual([a,b,c,d].map(u=>u.gem()),[650,649,600,600]);
});

test("抽選ダブルスは重複なし。32組の全回戦をアラームだけで完了",async()=>{
  const f=fixture(), {h,id}=await f.start({sg:0,cap:32,third:1,wait:1},64);
  await f.run();
  const {teams}=await h.get(id);
  assert.equal(teams.length,32);
  assert.equal(new Set(teams.flat()).size,64);
  for (let i=0;i<5;i++) { f.tick(60); await f.run(); }
  const t=await h.get(id);
  assert.equal(t.st,"done");
  assert.equal(t.matches.length,32);
  assert.equal(new Set(t.ranks.flat()).size,32);
});

test("不適切な名前と説明・残高不足・主催者の出場制限では預からない",async()=>{
  const f=fixture(), h=await f.user(1600);
  assert.ok((await h.mk({n:"ざこ"})).err);
  assert.ok((await h.mk({ds:"ざこ"})).err);
  assert.equal((await h.mk({play:1,rtMax:1200,pz:500})).err,"rate");
  h.account().gem=10;
  assert.equal((await h.mk({pz:11})).err,"gem");
  assert.equal(h.gem(),10);
  assert.ok((await h.mk({pz:10})).id);
});

test("決勝の報告と停止が重なっても、精算は一度だけ。順位がない3位分は返却",async()=>{
  for(const stop of [false,true]) {
    const f=fixture(), {h,id,ps:[a,b]}=await f.start({third:1,pz:500,split:[60,30,10]},2);
    const {gi}=await room(id,a,b);
    await a.res(id,gi,true);
    if (stop) await Promise.all([f.post("tnstop",{id,code:f.code}), b.res(id,gi,false)]);
    else await b.res(id,gi,false);
    const st=(await h.get(id)).st;
    assert.ok(st==="done" || (stop && st==="stop"));
    assert.deepEqual([h,a,b].map(u=>u.gem()),st==="done"?[150,900,750]:[600,600,600]);
    const {list}=await f.post("otnlog",{id,code:f.code});
    assert.equal(list.reduce((s,x)=>s+x.amount,0),0);
  }
});

test("ダブルスで主催者が2人目でも、自分のペアの結果は変更できない",async()=>{
  const f=fixture(), h=await f.user(), mate=await f.user();
  const {id}=await h.mk({sg:0,pair:1,play:1,mate:mate.fid});
  await h.call("tnleave",{id});
  const teams=[[mate,h]];
  for(let i=0;i<3;i++) teams.push([await f.user(),await f.user()]);
  for(const [a,b] of teams) {
    assert.equal((await a.join(id,{mate:b.fid})).ok,1);
    assert.equal((await b.join(id,{mate:a.fid})).ok,1);
  }
  f.tick(60);
  const {next,teams:draw}=await h.get(id);
  const opponent=draw[next.a].includes((await h.get(id)).me)?next.b:next.a;
  const ids=await Promise.all(teams.map(async ([a])=>(await a.get(id)).me));
  const foe=teams[ids.indexOf(draw[opponent][0])];
  const {gi}=await room(id,h,mate,...foe);
  await mate.res(id,gi,true); await foe[1].res(id,gi,false);
  assert.equal((await h.call("tnfix",{id,match:next.id,win:opponent})).err,"self");
});

const balance = u => {
  const {gem,gp,gy} = u.account();
  return [gem,gp,gy];
};

test("預かりは無償優先。停止・人数不足では有償の端数まで元に戻す", async()=>{
  for (const stop of [true,false]) {
    const f=fixture(), h=await f.user();
    Object.assign(h.account(),{gp:320,gy:610});
    const {id}=await h.mk({pz:500});
    assert.deepEqual(balance(h),[100,100,191]);
    const t=f.rows.get("tn:"+id);
    assert.deepEqual([t.gp,t.gy],[220,419]);
    if (stop) await f.post("tnstop",{id,code:f.code});
    else { f.tick(60); await f.run(); }
    assert.equal((await h.call("tnstop",{id})).err,"closed");
    assert.deepEqual(balance(h),[600,320,610]);
    const {list}=await f.post("otnlog",{id,code:f.code});
    assert.deepEqual(list.map(x=>[x.amount,x.gp,x.gy]),[[500,220,419],[-500,-220,-419]]);
  }
});

test("旧口座での賞金は無償、未受領分は有償を戻す。古い保存の再送で残高もコイン枠も変えない",async()=>{
  const f=fixture(), h=await f.user(), a=await f.user(), b=await f.user(1000,4);
  for (const u of [h,a]) {
    const x=u.account();
    delete x.gp; delete x.gy;
    x.log=[{pack:"p610"}];
    x.gd={v:11,t:f.now,gc:7};
  }
  a.account().gem=30;
  const old=[h,a].map(u=>({dv:"old",p:u.account().p,bs:u.account().p,nq:1,gem:u.gem(),gp:0,gy:0}));
  const {id}=await h.mk({pz:500,split:[70,30]});
  assert.deepEqual(balance(h),[100,100,191]);
  await a.join(id); await b.join(id);
  f.tick(60); await play(id,a,b);
  for (const [i,u] of [h,a].entries()) {
    const expected=i?[380,30,57]:[250,250,477];
    assert.deepEqual(balance(u),expected);
    assert.equal(u.account().gd.gc,7);
    for (const data of [old[i],old[i],{...old[i],bs:undefined}]) {
      const r=await u.call("save",data);
      assert.equal(r.ok,1);
      assert.equal(r.cut,undefined);
      assert.deepEqual(balance(u),expected);
      assert.equal(u.account().gd.gc,7);
    }
  }
});

test("サムネは作成・一覧・詳細で一致し、指定なしや不正値は0",async()=>{
  const f=fixture();
  for (const th of [undefined,0,3,7,-1,8,2.5,"5",null]) {
    const h=await f.user(), {id}=await h.mk({th});
    const expected=th===3 || th===7 ? th : 0;
    assert.equal(f.rows.get("tn:"+id).th,expected);
    assert.equal((await h.get(id)).th,expected);
    assert.equal((await h.call("tnls")).list.find(x=>x.id===id).th,expected);
  }
});

test("申込時は現在の下限だけを確認。開催中の引き上げ後も更新して次のゲームに進める",async()=>{
  const f=fixture(), h=await f.user(), a=await f.user();
  for (const bv of [undefined,0,1.5]) assert.equal((await h.mk({play:1,bv,pz:100})).err,"ver");
  assert.equal(h.gem(),600);
  const {id}=await h.mk({play:1,bv:1,bo:[2,2],deadlines:[f.now+86400,f.now+172800]});
  assert.equal(f.rows.get("tn:"+id).bv,undefined);
  for (const bv of [undefined,0]) assert.equal((await a.join(id,{bv})).err,"ver");
  assert.equal((await a.join(id,{bv:2})).ok,1);
  f.tick(60);
  const ready=(u,bv)=>u.call("tnready",{id,bv});
  assert.deepEqual(await ready(h,1),{w:1});
  assert.deepEqual(await ready(a,2),{w:1});
  assert.equal((await ready(h,1)).err,"ver");
  const {m}=await ready(h,2);
  assert.equal((await ready(a,2)).m.code,m.code);
  assert.equal((await ready(h,1)).err,"ver");
  assert.deepEqual(await ready(a,3),{w:1});
  await h.res(id,m.gi,true); await a.res(id,m.gi,false);
  assert.deepEqual(await ready(a,2),{w:1});
  Object.assign(f.env,{SS_TEST_NOW:"1",SS_TEST_MIN_BV:3});
  assert.equal((await ready(a,2)).err,"ver");
  assert.equal((await ready(h,2)).err,"ver");
  assert.deepEqual(await ready(h,3),{w:1});
  const second=(await ready(a,3)).m;
  assert.equal(second.gi,m.gi+1);
  assert.equal((await ready(h,3)).m.code,second.code);
  await h.res(id,second.gi,true); await a.res(id,second.gi,false);
  assert.equal((await h.get(id)).st,"done");
});

test("受付中に下限が上がったら新しい版で申し込める。古い待機は10秒で失効",async()=>{
  const f=fixture(), h=await f.user(), a=await f.user(), b=await f.user();
  const {id}=await h.mk({bv:undefined});
  Object.assign(f.env,{SS_TEST_NOW:"1",SS_TEST_MIN_BV:2});
  assert.equal((await a.join(id)).err,"ver");
  assert.equal((await a.join(id,{bv:2})).ok,1);
  assert.equal((await b.join(id,{bv:3})).ok,1);
  f.tick(60);
  assert.deepEqual(await b.call("tnready",{id,bv:3}),{w:1});
  f.tick(11);
  assert.deepEqual(await a.call("tnready",{id,bv:2}),{w:1});
  assert.ok((await b.call("tnready",{id,bv:2})).m);
});

test("ダブルスは4人の版がそろうまで待ち、低い側だけ更新を求める",async()=>{
  const f=fixture(), {id,ps:[a,b,c,d]}=await f.start({sg:0,pair:0});
  const ready=(u,bv)=>u.call("tnready",{id,bv});
  for (const u of [a,b,c]) assert.deepEqual(await ready(u,2),{w:1});
  assert.equal((await ready(d,1)).err,"ver");
  assert.deepEqual(await ready(d,3),{w:1});
  for (const u of [a,b,c]) assert.equal((await ready(u,2)).err,"ver");
  assert.equal((await d.get(id)).next.playing,0);
  for (const u of [a,b]) assert.deepEqual(await ready(u,3),{w:1});
  const {m}=await ready(c,3);
  for (const u of [a,b,c,d]) assert.equal((await ready(u,3)).m.code,m.code);
});

test("低い版のまま期限を過ぎた人は不戦敗",async()=>{
  const f=fixture(), {id,ps:[a,b]}=await f.start({wait:1},2);
  await a.ready(id);
  assert.deepEqual(await b.call("tnready",{id,bv:2}),{w:1});
  assert.equal((await a.ready(id)).err,"ver");
  f.tick(60); await f.run();
  const v=await b.get(id);
  assert.equal(v.matches[0].walkover,1);
  assert.ok(v.teams[v.matches[0].win].includes(v.me));
});

for (const sg of [1,0]) test("大会ではランク保護・対戦数・直近の相手・成績・各報酬を動かさない "+(sg?"単":"複"),async()=>{
  const f=fixture(), {id,ps}=await f.start({sg,pair:0},sg?2:4);
  f.rows.set("matchCounts",{ranked:6,casual:4});
  for (const u of ps) {
    Object.assign(u.account(),{rateGuard:{from:f.now,s:1,d:2},cl:"club"});
    f.rows.set("sqLast:"+u.id,{code:"previous",t:f.now});
  }
  const state=()=>structuredClone([...f.rows].filter(([k])=>!k.startsWith("tn")));
  const before=state(), {code,gi}=await room(id,...ps);
  const a=ps[0];
  assert.equal((await a.call("rhb",{m:code,s:[9,1]})).ok,1);
  for (const op of ["rate","rff","rate2","dqff","rstart","save","mission","lunchStart","lunchPlay","lunchEnd","xmstart","xmplay","xmfinish"])
    assert.equal((await a.call(op,{m:code,code,win:true})).err,"match");
  assert.deepEqual(await a.call("matchReward",{m:code}),{reward:0});
  const v=await a.get(id);
  for (const u of ps) {
    const {me}=await u.get(id);
    await u.res(id,gi,v.teams[v.next.a].includes(me));
  }
  assert.equal((await a.get(id)).st,"done");
  assert.deepEqual(state(),before);
});

async function duringSave(f, u, settle) {
  const get=f.storage.get;
  const p=u.account().p;
  let ran=false;
  f.storage.get=async k=>{
    if (k==="dl:"+u.id+":old") {
      f.storage.get=get;
      await settle();
      ran=true;
    }
    return get(k);
  };
  assert.equal((await u.call("save",{p,bs:p,nq:1,dv:"old"})).ok,1);
  assert.ok(ran);
}

test("保存が口座を読んだ後に預かり・返却・入賞があっても巻き戻さない",async()=>{
  const f=fixture(), h=await f.user();
  Object.assign(h.account(),{gp:400,gy:800});
  let tid;
  await duringSave(f,h, async()=>{ tid=(await h.mk({pz:300})).id; });
  assert.deepEqual(balance(h),[300,300,600]);
  assert.equal((await h.mk()).err,"daily");
  await duringSave(f,h, ()=>h.call("tnstop",{id:tid}));
  assert.deepEqual(balance(h),[600,400,800]);
  const {id,ps:[a,b]}=await f.start({pz:80},2);
  const {gi}=await room(id,a,b);
  await a.res(id,gi,true);
  await duringSave(f,a, ()=>b.res(id,gi,false));
  assert.deepEqual(balance(a),[680,0,0]);
});

test("初回とシーズンのジェムは保存の再送でも一度だけ付く",async()=>{
  const f=fixture(), a=await f.user(1400);
  Object.assign(a.account(),{wel:0,rs:-1,rw:1,gp:100,gy:200});
  const p=a.account().p;
  for (const data of [{},{bs:p,nq:1},{}]) {
    assert.equal((await a.call("save",{p,dv:"old",...data})).ok,1);
    assert.deepEqual(balance(a),[710,100,200]);
  }
});

for (const [action,amount] of [["lunchOpen",20],["me",40],["mission",2]]) {
  test("保存中のジェムと受取済みの印を保持する "+action,async t=>{
    const f=fixture(), a=await f.user();
    f.tick(5*86400);
    Object.assign(a.account(),{gp:100,gy:200});
    if (action==="lunchOpen") {
      f.rows.set("lunch:"+a.id,{earned:1,opened:0,rev:1});
      t.mock.method(crypto,"getRandomValues",arr=>arr.fill(188));
    }
    const claim=()=>a.call(action,{no:1});
    await duringSave(f,a,claim);
    assert.deepEqual(balance(a),[600+amount,100,200]);
    await claim();
    assert.deepEqual(balance(a),[600+amount,100,200]);
  });
}

test("部屋を渡す途中で全員が更新したら組み直し、古い結果は受け取らない",async()=>{
  const f=fixture(), {id,ps:[a,b]}=await f.start({},2);
  const first=await room(id,a,b);
  const ready=(u,bv)=>u.call("tnready",{id,bv});
  assert.deepEqual(await ready(b,2),{w:1});
  assert.equal((await a.ready(id)).err,"ver");
  const {m}=await ready(a,2);
  assert.notEqual(m.code,first.code);
  assert.equal(m.gi,first.gi+1);
  assert.equal((await ready(b,2)).m.code,m.code);
  assert.equal((await a.res(id,first.gi,false)).err,"game");
  assert.equal((await a.res(id,m.gi,true)).ok,1);
  for (const u of [a,b]) assert.deepEqual(await ready(u,3),{w:1});
  assert.equal((await b.res(id,m.gi,false)).ok,1);
  assert.equal((await a.get(id)).st,"done");
});

test("列を通さないランク戦の登録が両者から届いても、大会の部屋は大会だけで決着する",async()=>{
  const f=fixture(), {id,ps:[a,b]}=await f.start({pz:90},2);
  const {code:m,gi}=await room(id,a,b);
  for (const [u,op] of [[a,b],[b,a]]) {
    assert.equal((await u.call("rstart",{m,op:op.id,q:1})).err,"match");
    assert.equal((await u.call("rhb",{m,s:[2,2]})).ok,1);
  }
  assert.equal((await a.call("rff",{m})).err,"match");
  assert.equal((await b.call("rate",{m,op:a.id,win:true})).err,"match");
  await a.res(id,gi,true); await b.res(id,gi,false);
  assert.equal((await a.get(id)).st,"done");
  assert.deepEqual([a.gem(),b.gem()],[690,600]);
  for (const key of ["rf:"+m,"rm:"+m,"rd:"+m,"matchCounts","sqLast:"+a.id,"sqLast:"+b.id])
    assert.equal(f.rows.has(key),false,key);
});

test("メールの重複分を引く処理と大会停止が重なっても返却済みの有償分を消さない",async()=>{
  const f=fixture(), h=await f.user(), other=await f.user();
  Object.assign(h.account(),{gp:400,gy:800,mc:{s_t1gem:1}});
  f.rows.set("mcf2:s_t1gem",{[h.fid]:other.id});
  const {id}=await h.mk({pz:400});
  assert.deepEqual(balance(h),[200,200,400]);
  const get=f.storage.get;
  let stopped=false;
  f.storage.get=async k=>{
    if (k==="mails") {
      f.storage.get=get;
      assert.equal((await h.call("tnstop",{id})).ok,1);
      assert.deepEqual(balance(h),[600,400,800]);
      stopped=true;
    }
    return get(k);
  };
  await h.call("mail",{fid:h.fid});
  assert.ok(stopped);
  assert.deepEqual(balance(h),[300,300,600]);
  await h.call("mail",{fid:h.fid});
  assert.deepEqual(balance(h),[300,300,600]);
  assert.equal(h.account().mcdx,2);
});

test("メール受取の途中に大会の入賞が確定しても両方を一度ずつ残す",async()=>{
  const f=fixture(), {id,ps:[a,b]}=await f.start({pz:120},2);
  const {gi}=await room(id,a,b);
  f.tick(61);
  await a.res(id,gi,true);
  f.rows.set("mails",[{id:"gift",t:f.now,g:30,ti:"お礼",bo:"お礼"}]);
  const get=f.storage.get;
  f.storage.get=async k=>{
    if (k==="mails") {
      f.storage.get=get;
      assert.equal((await b.res(id,gi,false)).ok,1);
    }
    return get(k);
  };
  assert.equal((await a.call("mclaim",{mid:"gift"})).got,30);
  assert.equal((await a.call("mclaim",{mid:"gift"})).err,"done");
  assert.deepEqual(balance(a),[750,0,0]);
});

test("レートの下限と上限は種目別。境界値は参加可、主催者も同じ条件",async()=>{
  const f=fixture(), h=await f.user(900);
  for (const rtMin of [-1,1.5,"900",1200,1201])
    assert.ok((await h.mk({rtMin,rtMax:1200})).err);
  assert.equal((await h.mk({play:1,rtMin:1000,pz:100})).err,"low");
  assert.equal(h.gem(),600);
  for (const sg of [1,0]) {
    const host=sg?h:await f.user();
    const {id}=await host.mk({sg,rtMin:1000,rtMax:1200,pair:0});
    for (const [rt,err] of [[999,"low"],[1201,"rate"],[1000],[1200]]) {
      const u=sg?await f.user(rt,5,800):await f.user(800,5,rt);
      assert.deepEqual(await u.join(id),err?{err}:{ok:1});
    }
    for (const row of [await host.get(id),(await host.call("tnls")).list.find(x=>x.id===id)])
      assert.deepEqual([row.rtMin,row.rtMax],[1000,1200]);
  }
});

test("各自方式の日数は最初の期限だけで四捨五入し、一斉方式は0",async()=>{
  const f=fixture();
  for (const [seconds,per] of [[0,0],[1,1],[129599,1],[129600,2],[259200,3]]) {
    const h=await f.user(), t0=f.now+80000;
    const {id}=await h.mk({t0,deadlines:seconds?[t0+seconds,t0+600000]:[]});
    assert.equal((await h.get(id)).per,per);
    assert.equal((await h.call("tnls")).list.find(x=>x.id===id).per,per);
  }
});

function equip(u,ch,key,owned=[]) {
  u.account().cos=owned;
  u.account().p["ss-prof"]=JSON.stringify({fid:u.fid,lv:5,ch:{eq:ch},
    cos:{eq:{[ch]:key},own:{[key]:1}},coin:1234});
}

test("申込時のキャラと所持衣装だけを公開し、他のプロフィール項目を含めない",async()=>{
  const f=fixture(), h=await f.user(), {id}=await h.mk({cap:8});
  for (const [ch,key,owned,expected] of [
    ["frank","frank_king",["frank_king"],"frank_king"],
    ["frank","frank_king",[],""],
    ["frank","sausage_hero",["sausage_hero"],""],
    ["unknown","unknown_hat",["unknown_hat"],""],
    ["frank","frank_santa",[],"frank_santa"]
  ]) {
    const u=await f.user();
    equip(u,ch,key,owned);
    if (key==="frank_santa") Object.assign(u.account(),{bpu:1,bpc:{s:1,p:[50]}});
    assert.equal((await u.join(id)).ok,1);
    equip(u,"wiener","",[]);
    const p=(await h.get(id)).players.at(-1);
    assert.deepEqual(Object.keys(p).sort(),["ch","cs","k","nm","rt"]);
    assert.deepEqual([p.ch,p.cs],[ch==="unknown"?"sausage":ch,expected]);
  }
});

test("開催中の一覧は実際の回戦数と対戦中のペア名・先頭キャラだけを返す",async()=>{
  const f=fixture(), h=await f.user(), {id}=await h.mk({sg:0,pair:1,cap:16,bo:[1,1,1,2]});
  const a=await f.user(1500), b=await f.user(), c=await f.user(), d=await f.user();
  equip(a,"frank","frank_king",["frank_king"]); equip(c,"chorizo","");
  const list=async()=>(await h.call("tnls")).list;
  assert.equal("pl" in (await list())[0],false);
  for (const [u,v] of [[a,b],[b,a],[c,d],[d,c]]) assert.equal((await u.join(id,{mate:v.fid})).ok,1);
  f.tick(60); await f.run();
  const [row]=await list();
  assert.deepEqual([row.round,row.rounds,row.pl],[1,1,[]]);
  const m=await room(id,a,b,c,d);
  const active=(await list())[0];
  assert.deepEqual(active.pl,[{id:(await a.get(id)).next.id,a:"選手1・選手2",b:"選手3・選手4",ca:"frank",cb:"chorizo",w:a.fid}]);
  assert.ok(!JSON.stringify(active).includes(m.code));
  await a.res(id,m.gi,true);
  assert.deepEqual((await list())[0].pl,active.pl);
  await c.res(id,m.gi,false);
  assert.deepEqual((await list())[0].pl,[]);
  const second=await room(id,a,b,c,d);
  assert.equal((await list())[0].pl.length,1);
  await a.res(id,second.gi,true); await c.res(id,second.gi,false);
  assert.deepEqual(await list(),[]);
});

test("16試合同時でも一覧は個別に読まず、検索と再取得で共有し、次の回戦に更新する",async()=>{
  const f=fixture(), {h,id,ps}=await f.start({cap:32},32);
  for (let i=0;i<12;i++) await (await f.user()).mk({n:"別の大会"});
  const view=await h.get(id), games=[];
  for (const m of view.matches) {
    const [a,b]=[m.a,m.b].map(i=>ps[view.teams[i][0]-1]);
    games.push([a,b,await room(id,a,b)]);
  }
  const before={...f.stats};
  const list=async()=> (await h.call("tnls")).list.find(x=>x.id===id);
  const [row,again]=await Promise.all([list(),list()]);
  assert.deepEqual(again,row);
  assert.deepEqual([row.round,row.rounds,row.pl.length],[1,5,16]);
  assert.deepEqual(row.pl.map(m=>m.id),view.matches.map(m=>m.id));
  assert.equal((await h.call("tnls",{q:"別の"})).list.length,12);
  assert.deepEqual(await list(),row);
  assert.deepEqual(f.stats,{...before,reads:before.reads+8,scans:before.scans+1});
  for (const [a,b,m] of games) { await a.res(id,m.gi,true); await b.res(id,m.gi,false); }
  const next=await list();
  assert.deepEqual([next.round,next.rounds,next.pl],[2,5,[]]);
});

test("旧記録でも下限なし・標準キャラ・空の衣装と試合一覧で表示できる",async()=>{
  const f=fixture(), {id,h,ps}=await f.start({},2);
  await f.run();
  const t=f.rows.get("tn:"+id), row=f.rows.get("tnList:"+id);
  delete t.rtMin;
  for (const p of t.players) { delete p.ch; delete p.cs; }
  for (const k of ["rtMin","per","round","rounds","pl"]) delete row[k];
  const v=await h.get(id);
  assert.deepEqual([v.rtMin,v.per,v.players[0].ch,v.players[0].cs],[0,0,"sausage",""]);
  const [old]=(await h.call("tnls")).list;
  assert.deepEqual([old.rtMin,old.per,old.round,old.rounds,old.pl],[0,0,1,1,[]]);
  await room(id,...ps);
  assert.equal((await h.call("tnls")).list[0].pl[0].ca,"sausage");
});

test("旧一覧にない日数と対戦中の部屋は本体から一度だけ補う",async()=>{
  const f=fixture(), {id,h,ps}=await f.start({deadlines:[f.now+172860,f.now+345660]},2);
  await room(id,...ps);
  const row=f.rows.get("tnList:"+id);
  for (const k of ["per","round","rounds","pl"]) delete row[k];
  const [restored]=(await h.call("tnls")).list;
  assert.deepEqual([restored.per,restored.pl.length],[2,1]);
  f.tick(4);
  const before={...f.stats};
  assert.deepEqual((await h.call("tnls")).list,[restored]);
  assert.deepEqual(f.stats,{...before,reads:before.reads+2});
});

// ここから、ジェムの受け渡しと勝ち負けの穴をふさいだ所（12/23）
test("古い口座の行で上書きされても、台帳から預かり・賞金を一度だけ付け直す",async()=>{
  const f=fixture(), h=await f.user(), a=await f.user(1300), b=await f.user(1200);
  Object.assign(h.account(),{gp:320,gy:610});
  const old=structuredClone(h.account()), oldA=structuredClone(a.account());
  const {id}=await h.mk({pz:500});
  await a.join(id); await b.join(id);
  const held=balance(h);
  f.rows.set("a:"+h.id,structuredClone(old));            // ほかの処理が、預かる前の残高で上書き
  await h.call("me"); assert.deepEqual(balance(h),held);
  await h.call("me"); assert.deepEqual(balance(h),held);
  f.tick(60); await play(id,a,b);
  assert.equal(a.gem(),1100);
  f.rows.set("a:"+a.id,structuredClone(oldA));
  await a.call("save",{p:oldA.p,dv:"x"});                // 直後は、どの操作でも照合する
  assert.equal(a.gem(),1100);
  f.rows.set("a:"+a.id,structuredClone(oldA)); f.tick(86400);
  await a.call("me"); assert.equal(a.gem(),1100);        // あとからでも、起動の時に照合する
});

test("賞金を出せるのはレベル10以上・作って3日以上の人だけ。賞金なしなら開ける",async()=>{
  const f=fixture(), low=await f.user(1000,9), young=await f.user();
  young.account().t=f.now-86400;
  for (const u of [low,young]) {
    assert.equal((await u.mk({pz:50})).err,"hostlv");
    assert.equal(u.gem(),600);
    assert.ok((await u.mk()).id);
  }
  assert.equal((await (await f.user()).mk({pz:50,min:3})).err,"prize");
});

test("不戦勝だけの入賞には渡さず、主催者に有償のまま返す",async()=>{
  const f=fixture(), h=await f.user(), a=await f.user(1300), b=await f.user(1200);
  Object.assign(h.account(),{gp:600,gy:1200});
  const {id}=await h.mk({pz:100,wait:1});
  await a.join(id); await b.join(id);
  f.tick(60); await a.ready(id);
  f.tick(60); await f.run();
  const t=await a.get(id);
  assert.deepEqual([t.st,t.got,t.lost],["done",0,"walkover"]);
  assert.equal(a.gem(),600);
  assert.deepEqual(balance(h),[600,600,1200]);
  assert.equal((await h.get(id)).back,100);
});

test("始まった賞金つきの大会は主催者に止められない。合った結果も変えられない",async()=>{
  const f=fixture(), {h,id,ps:[a,b,c,d]}=await f.start({pz:100});
  await play(id,a,d);
  assert.equal((await h.call("tnstop",{id})).err,"prize");
  const m=(await h.get(id)).matches[0];
  assert.equal((await h.call("tnfix",{id,match:m.id,win:m.b})).err,"agreed");
  assert.equal((await f.post("tnstop",{id,code:f.code})).ok,1);
  assert.equal(h.gem(),600);
});

test("リード中に勝ちだけを送っても、相手が打っている間は決めない",async()=>{
  const f=fixture(), {id,h,ps:[a,b]}=await f.start({},2), m=await room(id,a,b);
  await b.call("rhb",{m:m.code,s:[4,6]});
  await a.res(id,m.gi,true,[6,4]);
  for (let i=0;i<4;i++) { f.tick(10); await b.call("rhb",{m:m.code,s:[4+i,6]}); await f.run().catch(()=>{}); }
  assert.equal((await h.get(id)).st,"live");
  assert.equal((await h.get(id)).matches[0].games.length,0);
  await b.res(id,m.gi,true,[11,6]);                       // 相手も勝ちと送った＝食い違い。やり直しか点数で決める
  const t=await h.get(id);
  assert.ok(!t.matches[0].games.length || t.matches[0].games[0].win===t.matches[0].b);
});

test("食い違いが3回続いたら主催者が決める。決めなければ期限で決着し、止まらない",async()=>{
  for (const byHost of [true,false]) {
    const f=fixture(), {id,h,ps:[a,b]}=await f.start({pz:100,wait:3},2);
    for (let i=0;i<3;i++) {
      const m=await room(id,a,b);
      await a.res(id,m.gi,true); await b.res(id,m.gi,true);
    }
    assert.equal((await a.ready(id)).hold,1);
    if (byHost) {
      const x=(await h.get(id)).matches[0];
      assert.equal((await a.call("tnfix",{id,match:x.id,win:x.b})).err,"host");
      assert.equal((await h.call("tnfix",{id,match:x.id,win:x.b})).ok,1);
    } else { f.tick(180); await f.run(); }
    assert.equal((await h.get(id)).st,"done");
    assert.equal([h,a,b].reduce((n,u)=>n+u.gem(),0),1800);
  }
});

test("長い試合は、合図が続いていれば部屋の期限を延ばす",async()=>{
  const f=fixture(), {id,h,ps:[a,b]}=await f.start({},2), m=await room(id,a,b);
  for (let i=0;i<20;i++) { f.tick(50); await a.call("rhb",{m:m.code,s:[5,5]}); await b.call("rhb",{m:m.code,s:[5,5]}); await f.run().catch(()=>{}); }
  assert.equal((await a.res(id,m.gi,true)).ok,1);
  assert.equal((await b.res(id,m.gi,false)).ok,1);
  assert.equal((await h.get(id)).st,"done");
});

test("開け閉め：閉じている間は開けず参加もできない。公式だけの段階もある",async()=>{
  const f=fixture(), h=await f.user(), a=await f.user();
  assert.equal((await f.post("otnsw",{mode:2})).err,"auth");
  await f.post("otnsw",{code:f.code,mode:1});
  assert.equal((await h.mk()).err,"off");
  const {id}=await h.mk({off:1,code:f.code}); assert.ok(id);
  assert.equal((await a.join(id)).ok,1);
  await f.post("otnsw",{code:f.code,mode:0});
  assert.equal((await h.join(id)).err,"off");
  assert.equal((await h.call("tnls")).mode,0);
});

test("自分の大会と呼び出し・打てる時刻の約束",async()=>{
  const f=fixture(), {id,h,ps:[a,b]}=await f.start({deadlines:[f.now+7200,f.now+9000]},2);
  await b.ready(id);
  const [x]=(await a.call("tnmine")).list;
  assert.deepEqual([x.id,x.joined,x.isHost,x.call.foeHere],[id,1,0,1]);
  assert.equal((await h.call("tnmine")).list[0].isHost,1);
  assert.deepEqual((await (await f.user()).call("tnmine")).list,[]);
  assert.equal((await a.call("tnwish",{id,t:f.now+600})).ok,1);
  assert.ok((await a.call("tnwish",{id,t:f.now+99999})).err);
  const c=(await b.call("tnmine")).list[0].call;
  assert.equal(c.at[1-c.mine],f.now+600);
});

test("でたらめな操作を続けても、ジェムの合計は増えも減りもしない",async()=>{
  let seed=7; const rnd=n=>(seed=(seed*1103515245+12345)&0x7fffffff)%n;
  for (let g=0;g<40;g++) {
    const f=fixture(), us=[]; for (let i=0;i<6;i++) us.push(await f.user(1000+i*10,i?10:4));
    us.forEach((u,i)=>Object.assign(u.account(),{gp:i*90,gy:i*170}));
    const sum=()=>us.reduce((n,u)=>n+u.gem(),0)+[...f.rows].filter(([k])=>k.startsWith("tn:")).reduce((n,[,t])=>n+(t.held||0),0);
    const h=us[5], {id}=await h.mk({pz:1+rnd(500),third:1,split:[60,30,10],play:rnd(2),wait:1}); assert.ok(id);
    for (const u of us.slice(0,5)) if (rnd(5)) await u.join(id);
    f.tick(60);
    for (let s=0;s<90;s++) {
      const u=us[rnd(6)], k=rnd(12);
      if (k<5) { const r=await u.ready(id); if (r.m) await u.res(id,r.m.gi,!!rnd(2)); }
      else if (k===5) f.tick(rnd(40));
      else if (k===6) await f.run().catch(()=>{});
      else if (k===7) await h.call("tnfix",{id,match:1+rnd(6),win:rnd(5)});
      else if (k===8) { const old=structuredClone(u.account()); await u.ready(id); await f.run().catch(()=>{}); f.rows.set("a:"+u.id,old); await u.call("me"); }
      else if (k===9 && !rnd(12)) await f.post("tnstop",{id,code:f.code});
      else if (k===10 && !rnd(6)) { const r=await u.ready(id); if (r.m) await Promise.all([u.res(id,r.m.gi,true),u.res(id,r.m.gi,true)]); }
      else await u.get(id);
      assert.equal(sum(),3600);
      for (const x of us) { const [gem,gp,gy]=balance(x); assert.ok(gp>=0 && gp<=gem && gy>=0); }
    }
    for (let i=0;i<60;i++) { f.tick(60); await f.run().catch(()=>{}); }
    const t=f.rows.get("tn:"+id);
    assert.notEqual(t.st,"live"); assert.equal(t.held||0,0); assert.equal(sum(),3600);
  }
});

test("部屋を渡した後に片方が閉じたら、待っている方が勝つ。つながらない時は主催者に任せる",async()=>{
  const f=fixture(), {id,h,ps:[a,b]}=await f.start({wait:1},2);
  await room(id,a,b);
  for (let i=0;i<30 && (await h.get(id)).st==="live";i++) { f.tick(5); await a.ready(id); }
  const t=await h.get(id);
  assert.equal(t.st,"done"); assert.ok(t.teams[t.ranks[0][0]].includes((await a.get(id)).me));
  const g=fixture(), s=await g.start({wait:1},2); let hold=0;
  for (let i=0;i<120 && (await s.h.get(s.id)).st==="live";i++) { g.tick(5); for (const u of s.ps) hold|=(await u.ready(s.id)).hold||0; }
  assert.equal(hold,1); assert.equal((await s.h.get(s.id)).st,"done");
});

test("サーバーが止まって処理が遅れても、まとめて不戦敗にしない",async()=>{
  const f=fixture(), {id,h,ps}=await f.start({wait:3});
  f.tick(400);                                            // 開始の処理が6分以上おくれた
  await f.run(); assert.equal((await h.get(id)).matches.length,2);
  f.tick(900); await f.run();                             // 呼び出しの途中で15分止まった
  const t=await h.get(id); assert.equal(t.st,"live"); assert.ok(t.matches.every(m=>m.win==null));
  f.tick(61); await f.run();
  assert.ok((await h.get(id)).matches[0].win!=null);
});

// Codex の見直しで見つかった所（12/23）
test("控えより古い所から抜けていたら、運営の記録に残す",async()=>{
  const f=fixture(), h=await f.user(), e=[]; for (let s=2;s<=61;s++) e.push({s,d:1,gp:0,gy:0,id:"x",kind:"prize",t:f.now});
  f.rows.set("tnG:"+h.id,{n:61,e}); await h.call("me");
  assert.equal((await f.post("otnlog",{code:f.code})).list.filter(x=>x.kind==="gap" && x.missing===1).length,1);
  const g=h.gem(); await h.call("me"); assert.equal(h.gem(),g);
});
test("サーバーが入れ替わってメモリの合図が消えても、保存した控えがあれば部屋を捨てない",async()=>{
  const f=fixture(), {id,h,ps:[a,b]}=await f.start({},2), m=await room(id,a,b);
  f.rows.set("hs:"+m.code,{[a.id]:{t:f.now+158,s:[5,4]},[b.id]:{t:f.now+158,s:[4,5]}});
  f.tick(100); await f.run();
  assert.equal(f.rows.get("tn:"+id).matches[0].room.code,m.code);
  await a.call("rhb",{m:m.code,s:[6,4]}); f.tick(20); assert.equal((await a.res(id,m.gi,true)).ok,1);
});
test("決まらない試合の保留は、不戦敗までの設定によらず3分",async()=>{
  for (const wait of [1,10]) {
    const f=fixture(), {id,h,ps:[a,b]}=await f.start({wait},2);
    for (let i=0;i<3;i++) { const m=await room(id,a,b); await a.res(id,m.gi,true); await b.res(id,m.gi,true); }
    const t=f.rows.get("tn:"+id); assert.equal(t.matches[0].until-t.matches[0].called,180);
  }
});
test("好きな時間の大会も、サーバーが止まっていた分は期限を延ばす",async()=>{
  const f=fixture(), {id,h}=await f.start({deadlines:[f.now+7200,f.now+14400]},4); await f.run().catch(()=>{});
  f.tick(7140+121); await f.run(); assert.equal(f.rows.get("tn:"+id).round,1);
  f.tick(90); await f.run(); assert.equal(f.rows.get("tn:"+id).round,2);
});
test("続いている大会は、終わった大会が増えても自分の一覧に残る",async()=>{
  const f=fixture(), h=await f.user(), a=await f.user(), {id}=await h.mk({t0:f.now+20*86400}); await a.join(id);
  for (let i=0;i<25;i++) { const u=await f.user(), r=await u.mk({}); }
  const L=f.rows.get("tnMine:"+a.id); for (let i=0;i<30;i++) L.unshift({id:"zzzzzzzzzz"+String(i).padStart(2,"0"),x:1});
  f.rows.set("tnMine:"+a.id,L); const u=await f.user(), r=await u.mk(); await a.join(r.id);
  assert.ok(f.rows.get("tnMine:"+a.id).some(x=>x.id===id)); assert.ok(f.rows.get("tnMine:"+a.id).length<=23);
  assert.deepEqual((await a.call("tnmine",{live:1})).list.map(x=>x.id),[r.id,id]);
});
test("大会を開く時の照合でも、抜けは記録に残る",async()=>{
  const f=fixture(), h=await f.user(), e=[]; for (let s=2;s<=61;s++) e.push({s,d:1,gp:0,gy:0,id:"x",kind:"prize",t:f.now});
  f.rows.set("tnG:"+h.id,{n:61,e}); assert.ok((await h.mk({pz:50})).id); await h.call("me");
  assert.equal((await f.post("otnlog",{code:f.code})).list.filter(x=>x.kind==="gap").length,1); assert.equal(h.account().tngap,1);
});
test("続いている大会は、止まった大会にたくさん出ていても一覧に残る",async()=>{
  const f=fixture(), a=await f.user(), h=await f.user(), {id}=await h.mk({t0:f.now+20*86400}); await a.join(id);
  for (let i=0;i<65;i++) { const u=await f.user(), r=await u.mk({t0:f.now+10*86400}); await a.join(r.id); await u.call("tnstop",{id:r.id}); }
  assert.deepEqual((await a.call("tnmine",{live:1})).list.filter(x=>x.st==="open").map(x=>x.id),[id]);
  assert.deepEqual((await a.call("tnmine",{live:1})).list.map(x=>x.id),[id]);
  assert.ok((await a.call("tnmine")).list.length<=24);
});
test("サーバーが何度入れ替わっても、合図の控えが新しければ部屋を守る。つながらない時の保留も3分",async()=>{
  const f=fixture(), {id,ps:[a,b]}=await f.start({wait:10},2), m=await room(id,a,b);
  let n=f.now+60; const go=async s=>{ f.tick(s); n+=s; f.rows.set("hs:"+m.code,{[a.id]:{t:n-2,s:[5,4]}}); await f.run().catch(()=>{}); };
  for (const s of [91,31,31,31]) { await go(s); assert.equal(f.rows.get("tn:"+id).matches[0].room?.code,m.code); }
  const g=fixture(), s=await g.start({wait:10},2);
  for (let i=0;i<3;i++) { await room(s.id,...s.ps); g.tick(90); await g.run(); }
  const x=g.rows.get("tn:"+s.id).matches[0]; assert.equal(x.hold,1); assert.equal(x.until,g.now+60+270+180);
});

test("賞金を預けたすぐ後のシーズン報酬・初回の報酬も、一度だけ",async()=>{
  const f=fixture(), h=await f.user(1400); Object.assign(h.account(),{rs:-1,rw:1,wel:0});
  const base=h.gem(); await h.mk({pz:100}); const m=await h.call("mission"); assert.ok(m.gem!=null,JSON.stringify(m).slice(0,60));
  assert.equal(h.gem(),base-100+60+50+2);
  await h.call("me"); await h.call("mission"); assert.equal(h.gem(),base-100+60+50+2);
});
test("取引がやり直されても、買い物・報酬・賞金は一度だけ",async()=>{
  const f=fixture(), tr=f.storage.transaction; let twice=1;
  // 取引の中身を1回流してから取り消し、もう一度流す
  f.storage.transaction=fn=>tr.call(f.storage,async tx=>{ if (twice) { const copy=new Map([...f.rows].map(([k,v])=>[k,structuredClone(v)])); try { await fn(tx); } catch (e) {} f.rows.clear(); for (const [k,v] of copy) f.rows.set(k,v); } return fn(tx); });
  const {h,id,ps:[a,b]}=await f.start({pz:80},2); assert.equal(h.gem(),520);
  await play(id,a,b); assert.equal(a.gem(),680);
  assert.ok((await a.call("mission")).gem); assert.equal(a.gem(),682); await a.call("me"); assert.equal(a.gem(),682);
});

test("どの操作の途中に賞金・返金・預かりが入っても、大会のジェムは必ず1回だけ反映される",async()=>{
  // 操作の途中の、口座を読んだ直後の1か所ずつに割り込ませる
  const ops=[["me",{}],["mission",{}],["daily",{}],["gacha",{kind:"sh",n:1}],["save",null],["code",{}],["age",{band:"adult"}],["me",{nm:"なまえ",fid:1}]];
  for (const [op,body] of ops) for (let at=1;at<=4;at++) for (const kind of ["prize","refund","hold"]) {
    const f=fixture(); let u, act, delta;
    if (kind==="prize") { const {id,ps:[a,b]}=await f.start({pz:80},2), {gi}=await room(id,a,b); await a.res(id,gi,true); u=a; delta=80; act=()=>b.res(id,gi,false); }
    else { u=await f.user(); if (kind==="refund") { const {id}=await u.mk({pz:100}); delta=100; act=()=>f.post("tnstop",{id,code:f.code}); } else { delta=-100; act=()=>u.mk({pz:100}); } }
    const before=u.gem(), orig=f.storage.get, tr=f.storage.transaction; let hit=0, done=0, inTx=0;
    f.storage.transaction=fn=>tr.call(f.storage,async t=>{ inTx++; try { return await fn(t); } finally { inTx--; } });   // 取引の中には割り込めない
    f.storage.get=async k=>{ const v=await orig(k); if (k==="a:"+u.id && !inTx && ++hit===at) { f.storage.get=orig; await act(); done=1; } return v; };
    await u.call(op,op==="save"?{p:u.account().p,dv:"z"}:body.fid?{...body,fid:u.fid}:body); f.storage.get=orig; if (!done) await act();
    await u.call("me"); await u.call("me");
    const L=f.rows.get("tnG:"+u.id), x=u.account(); assert.equal(x.tng,L.n);
    // ほかの操作で動いた分（受取の印・ガチャの記録）を引けば、大会の分だけが残る
    const other=(x.mDay?2:0)-(x.glog?.length||0)*40;
    assert.equal(x.gem-before-other,delta,[op,at,kind,x.gem,before,other].join());
  }
});
test("古い口座の上書きのあと長くたっても、ジェムを使う前に必ず台帳と合わせる",async()=>{
  const f=fixture(), h=await f.user(); h.account().gem=100;
  const old=structuredClone(h.account()), {id}=await h.mk({pz:100}); f.rows.set("a:"+h.id,structuredClone(old)); f.tick(301);
  assert.equal((await h.call("gacha",{kind:"sh",n:1})).err,"gem"); assert.equal(h.gem(),0);
  const g=fixture(), {id:t,ps:[a,b]}=await g.start({pz:100},2); Object.assign(a.account(),{gem:100,gp:100,gy:200});
  const o=structuredClone(a.account()); await play(t,a,b); g.rows.set("a:"+a.id,o); g.tick(301);
  assert.ok((await a.call("gacha",{kind:"sh",n:1})).got); await a.call("me"); assert.deepEqual(balance(a),[160,100,200]);
});
test("口座が上書きされても、大会を開けるのは1日1回",async()=>{
  const f=fixture(), h=await f.user(), old=structuredClone(h.account()), {id}=await h.mk({pz:50});
  f.rows.set("a:"+h.id,old); await h.call("me"); await f.post("tnstop",{id,code:f.code}); assert.equal(h.gem(),600);
  assert.equal((await h.mk()).err,"daily"); f.tick(86400); assert.ok((await h.mk()).id);
});
test("支払いの途中に預かりが入っても、残高はマイナスにならない",async()=>{
  for (const [op,body] of [["gacha",{kind:"sh",n:1}],["cl_new",{name:"あたらしい",nm:"x"}],["cosga",{ch:"sausage",n:1,rq:"q1"}],["buy",{kind:"rk",k:"1"}]]) for (let at=1;at<=5;at++) {
    const f=fixture(), h=await f.user(); h.account().gem=100;
    const orig=f.storage.get, tr=f.storage.transaction; let hit=0, inTx=0, done=0;
    f.storage.transaction=fn=>tr.call(f.storage,async t=>{ inTx++; try { return await fn(t); } finally { inTx--; } });
    f.storage.get=async k=>{ const v=await orig(k); if (/^(a|tnG):/.test(k) && !inTx && ++hit===at) { f.storage.get=orig; done=1; assert.ok((await h.mk({pz:100})).id || 1); } return v; };
    await h.call(op,{...body,fid:h.fid}); f.storage.get=orig; await h.call("me"); await h.call("me");
    assert.ok(h.gem()>=0,[op,at,h.gem()].join());
  }
});
test("主催者が出直しても、開けるのは1日1回",async()=>{
  const f=fixture(), h=await f.user(), {id}=await h.mk({play:1}); delete h.account().tnDay;
  assert.equal((await h.call("tnleave",{id})).ok,1); assert.equal((await h.join(id)).ok,1); await f.post("tnstop",{id,code:f.code});
  assert.equal((await h.mk()).err,"daily");
});

test("衣装ガチャ・セール・クラン作成も、途中で古い口座に上書きされたらマイナスにせず見送る",async()=>{
  for (const [op,body] of [["gacha",{kind:"sh",n:1}],["cosga",{ch:"sausage",n:1,rq:"q1"}],["cl_new",{name:"あたらしい",nm:"x"}]]) for (let at=1;at<=3;at++) {
    const f=fixture(), h=await f.user(); h.account().gem=100; h.account().clq="oldclan1";
    f.rows.set("cl:oldclan1",{id:"oldclan1",n:"前",mem:[],req:[{id:h.id}],jm:1});
    const old=structuredClone(h.account()), orig=f.storage.get, tr=f.storage.transaction; let hit=0, inTx=0;
    f.storage.transaction=fn=>tr.call(f.storage,async t=>{ inTx++; try { return await fn(t); } finally { inTx--; } });
    f.storage.get=async k=>{ const v=await orig(k); if (/^(a|tnG):/.test(k) && !inTx && ++hit===at) { f.storage.get=orig; await h.mk({pz:100}); f.rows.set("a:"+h.id,structuredClone(old)); } return v; };
    const r=await h.call(op,{...body,fid:h.fid}); f.storage.get=orig; await h.call("me");
    assert.ok(h.gem()>=0,[op,at,h.gem(),r.err].join());
    if (op==="cl_new" && r.err) assert.equal(f.rows.get("cl:oldclan1").req.length,1);
  }
});
test("開いた日の印は、ほかの大会の履歴が増えても残る",async()=>{
  const f=fixture(), h=await f.user(), {id}=await h.mk(); await f.post("tnstop",{id,code:f.code}); delete h.account().tnDay;
  for (let i=0;i<25;i++) { const u=await f.user(), r=await u.mk(); assert.equal((await h.join(r.id)).ok,1); await u.call("tnstop",{id:r.id}); await h.call("tnmine"); }
  assert.equal((await h.mk()).err,"daily");
});
test("メールの重複分の補正の前にも台帳と合わせる",async()=>{
  const f=fixture(), h=await f.user(), o=await f.user(); h.account().gem=300; h.account().mc={s_t1gem:1}; f.rows.set("mcf2:s_t1gem",{[h.fid]:o.id});
  const old=structuredClone(h.account()); await h.mk({pz:100}); f.rows.set("a:"+h.id,old); f.tick(301);
  await h.call("mail",{fid:h.fid}); await h.call("me"); assert.ok(h.gem()>=0,String(h.gem())); assert.equal(h.account().mcdx,2);
});

test("大会の称号：公式の入賞・初陣・32人の主催は確定と同じ取引で1回だけ。止めてある時と不戦勝だけの人には付かない",async()=>{
  for (const on of [true,false]) {
    const f=fixture(); if (on) f.env.SS_RANK="1";
    const {h,id,ps:[a,b,c,d]}=await f.start({off:1,code:f.code});
    assert.equal(f.rows.get("tn:"+id).off,1);
    const pair=async()=>{ for(const m of f.rows.get("tn:"+id).matches.filter(m=>m.win==null&&m.b!=null)) { const t=f.rows.get("tn:"+id), u=i=>[a,b,c,d].find(x=>x.id===t.players.find(p=>p.k===t.teams[i][0]).uid); await play(id,u(m.a),u(m.b)); } };
    await a.get(id); await f.run?.().catch(()=>{});
    await pair(); await pair();
    const t=f.rows.get("tn:"+id); assert.equal(t.st,"done");
    const uid=i=>t.players.find(p=>p.k===t.teams[i][0]).uid, has=(u,k)=>!!f.rows.get("a:"+u).titles?.includes(k);
    const [w]=t.ranks[0], [s]=t.ranks[1];
    assert.equal(has(uid(w),"champion"),on); assert.equal(has(uid(w),"podium"),on); assert.equal(has(uid(s),"podium"),on);
    assert.equal(has(uid(s),"champion"),false);
    for (const u of [a,b,c,d]) assert.equal(has(u.id,"debut"),on);
    assert.equal(has(h.id,"debut"),false); assert.equal(has(h.id,"host32"),false);
    assert.equal(f.rows.get("a:"+h.id).tt?.host,on?4:undefined);
    await a.get(id); assert.equal(f.rows.get("a:"+uid(w)).tt?.cups,on?1:undefined);
  }
  // だれも打たずに終わった大会：初陣も入賞も付かない
  const f=fixture(); f.env.SS_RANK="1";
  const {id,ps}=await f.start({off:1,code:f.code},2);
  for (let i=0;i<40 && f.rows.get("tn:"+id).st!=="done" && f.rows.get("tn:"+id).st!=="cancel";i++) { f.tick(200); await ps[0].get(id); try { await f.run(); } catch {} }
  for (const u of ps) assert.equal((f.rows.get("a:"+u.id).titles||[]).length,0);
});

// 口座の行を、前の写しに戻す（読んでから書くまでに大会が動いた時の上書きと同じ状態）
const rewind=(f,u,old)=>f.rows.set("a:"+u.id,structuredClone(old));

test("古い写しで上書きされても、優勝の称号・回数・賞金が1回ぶんだけ戻る",async()=>{
  const f=fixture(); f.env.SS_RANK="1";
  const {id,ps}=await f.start({off:1,code:f.code,pz:100,split:[100]},4);
  const pair=async()=>{ for(const m of f.rows.get("tn:"+id).matches.filter(m=>m.win==null&&m.b!=null)) { const t=f.rows.get("tn:"+id), u=i=>ps.find(x=>x.id===t.players.find(p=>p.k===t.teams[i][0]).uid); await play(id,u(m.a),u(m.b)); } };
  await ps[0].get(id); await f.run().catch(()=>{}); await pair();
  const olds=new Map(ps.map(u=>[u.id,structuredClone(u.account())]));
  await pair();
  const t=f.rows.get("tn:"+id); assert.equal(t.st,"done");
  const w=ps.find(u=>u.id===t.players.find(p=>p.k===t.teams[t.ranks[0][0]][0]).uid), gem=w.gem();
  assert.ok(w.account().titles.includes("champion")); assert.equal(w.account().tt.cups,1);
  rewind(f,w,olds.get(w.id)); assert.ok(!w.account().titles?.includes("champion"));
  await w.call("tnmine"); await w.call("tnmine");
  assert.equal(w.gem(),gem); assert.ok(w.account().titles.includes("champion")); assert.equal(w.account().tt.cups,1);
});

test("退会の控えは、古い写しに戻っていても大会のジェムと合う（預けた分は増えない・受け取った分は消えない）",async()=>{
  const f=fixture(), h=await f.user(), old=structuredClone(h.account());
  const {id}=await h.mk({pz:100}); assert.ok(id); assert.equal(h.gem(),500);
  rewind(f,h,old); assert.equal(h.gem(),600);
  f.tick(400);
  const r=await h.call("adel"); assert.equal(r.ok,1,JSON.stringify(r));
  assert.equal(f.rows.get("dela:"+h.id).gem,500);
});
