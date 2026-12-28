import test from "node:test";
import assert from "node:assert/strict";
import { fixture, code } from "./ranking-fixture.mjs";
import { catalog, tournament, grantTitle, division, match } from "./titles.js";

const entry = (r,key) => r.list.find(v => v.key === key);
const huge = { jump: 99999, perfect: 99999, smash: 999, serve: 999, net: -2, slide: 1.1,
  counter: "1000", wonRally: 999, wins: 99999, upset: 1, cups: 8, spare: 1 };

test("69件の固定キー。旧アカウントの勝敗・持ち物・開封数を初回だけ引き継ぐ", async t => {
  const f = fixture(t,false), a = await f.user();
  Object.assign(a.read(), { rw: 92, rl: 70, drw: 6, drl: 30, rrew: { s:0, w:2, l:3 },
    gear: { rk:Array.from({length:30},(_,i) => String(i+1)).concat("1","999") },
    cos:[], titles:["holyNight"], title:"holyNight", chars:["frank","wiener","chorizo","frank"] });
  a.read().p["ss-prof"] = JSON.stringify({ wins: 999999, msN:99999, coin:999, games:999999, ch:{eq:"frank"} });
  f.rows.set("lunch:"+a.id,{opened:105});
  f.env.SS_RANK = "1";
  const r = await a.api("ttl");
  assert.equal(r.list.length,70);   // 69件＋今のシーズンの大会王者
  assert.ok(r.list.some(x => /^cup\d+$/.test(x.key)));
  assert.equal(Object.keys(catalog).length,69);
  assert.equal(entry(r,"allChars").n,4);
  assert.equal(entry(r,"win1k").n,100);
  assert.equal(entry(r,"allRackets").n,30);
  assert.equal(entry(r,"mission300").n,0);
  for (const k of ["loss100","firstWin","win100","racket30","lunch100"]) assert.ok(r.fresh.includes(k));
  assert.ok(!r.fresh.includes("holyNight"));
  assert.equal(r.title,"holyNight");
  assert.deepEqual(await a.api("ttl"),r);
  assert.equal(a.read().tt.losses,103);
  assert.equal(a.read().tt.days,1);
});

test("両端末の同時報告、再送、端末固有の上限、無効な番号", async t => {
  const f = fixture(t), a = await f.user(), b = await f.user(1200), m = code();
  assert.ok((await a.api("rate",{ m:code(), op:b.id, win:true, ts:huge })).err);
  assert.equal(a.read().tt.jump,undefined);
  f.rows.set("rf:"+m,{ a:a.id, op:b.id, b:b.id, t:f.now()-20 });
  const send = (u,v) => u.api("rate",{ m, op:v.id, win:u===a, ts:huge });
  await Promise.all([send(a,b),send(b,a)]);
  await Promise.all([send(a,b),send(b,a)]);
  const p = a.read().tt;
  assert.deepEqual([p.wins,p.jump,p.perfect,p.smash,p.upset,p.rally],[1,150,300,15,1,200]);
  for (const k of ["counter","slide","serve","net","cups"]) assert.equal(p[k],undefined);
  assert.equal(b.read().tt.losses,1);
  assert.equal(b.read().tt.spareWin,undefined);
  assert.equal(a.read().title,undefined);
  assert.ok(a.read().titles.includes("perfect20"));
  assert.equal(f.rows.get("rd:"+m).ts,undefined);
});

test("ダブルスは決着後に届いた報告も本人の分だけ。再起動・再送・申告の不一致", async t => {
  const f = fixture(t), { users, m } = await f.doubles();
  f.tick(12);
  const send = i => users[i].api("rate2",{ code:m, win:i<2, ts:{ jump:7 } });
  await send(0);
  assert.equal(users[0].read().tt.wins,0);
  await send(2);
  f.restart();
  await Promise.all([send(1),send(1),send(3),send(0),send(2)]);
  for (const [i,u] of users.entries()) {
    const p = u.read().tt;
    assert.equal(p.jump,7);
    assert.equal(p.wins,+(i<2));
    assert.equal(p.losses,+(i>=2));
    if (i<2) assert.equal(p.partner,1);
  }
  const bad = await f.doubles();
  for (const i of [0,2]) await bad.users[i].api("rate2",{code:bad.m,win:true,ts:huge});
  assert.equal(bad.users[0].read().tt.wins,0);
  assert.equal(bad.users[0].read().tt.jump,undefined);
});

test("新着の一部だけ確認、装備・解除・飾りの所有確認、公開プロフィールの許可項目", async t => {
  const f = fixture(t), a = await f.user(), b = await f.user();
  const gem = a.read().gem;
  await f.ref(a,b,code(),[11,0]);
  const r = await a.api("ttl");
  assert.ok(r.fresh.includes("firstWin") && r.fresh.includes("shutout"));
  assert.equal((await a.api("tput",{key:"champion"})).err,"title");
  assert.equal((await a.api("tput",{key:"__proto__"})).err,"title");
  const eq = await a.api("tput",{key:"firstWin"});
  assert.equal(f.rows.get("title:"+a.id),"firstWin");
  for (const keys of [["firstWin","firstWin"],["champion"],["a","b","c","d"]])
    assert.equal((await a.api("tshow",{keys})).err,"title");
  await Promise.all([a.api("tshow",{keys:["shutout","firstWin"]}),a.api("tseen",{keys:["firstWin"]})]);
  const after = await a.api("ttl");
  assert.ok(!after.fresh.includes("firstWin") && after.fresh.includes("shutout"));
  assert.equal(after.title,"firstWin");
  const self = (await a.api("prof",{self:1})).prof;
  const other = (await b.api("prof",{pk:eq.titleKey})).prof;
  assert.deepEqual(other,{...self,me:0});
  assert.equal(other.title,"firstWin");
  assert.deepEqual(other.show,["shutout","firstWin"]);
  assert.equal(other.rec.length,8);
  assert.equal(other.rec[1],1);
  assert.equal(other.r.s.w,1);
  assert.equal(other.r.s.pos,1);
  assert.equal(other.bd.length,5);
  assert.deepEqual(other.topCh,[["sausage",1]]);
  for (const k of ["id","sec","titleKey","p","tt","titles","email","fid","gem","friends"]) assert.ok(!(k in other));
  for (const v of [a.id,b.id,eq.titleKey]) assert.ok(!JSON.stringify(other).includes(v));
  await a.api("tput",{key:""});
  assert.equal(f.rows.has("title:"+a.id),false);
  assert.equal(a.read().gem,gem);
  await grantTitle(f.storage,a.read(),"holyNight");
  assert.equal(a.read().title,"holyNight");
  await a.api("tput",{key:"firstWin"});
  await grantTitle(f.storage,a.read(),"holyNight");
  assert.equal(a.read().title,"firstWin");
  f.rows.delete("a:"+a.id);
  assert.equal((await b.api("prof",{pk:eq.titleKey})).err,"none");
});

test("フレンド戦は全員が一致した時だけ。CPUを含む試合・試験・無効な審判結果は含めない", async t => {
  const f = fixture(t), a = await f.user(), b = await f.user();
  const { m } = await a.api("lunchStart",{mode:"friend",mask:3,seat:0});
  await b.api("lunchStart",{mode:"friend",mask:3,seat:1,m});
  f.tick(8);
  await a.api("lunchPlay",{m,seat:0,sc:[9,10]});
  await b.api("lunchPlay",{m,seat:1,sc:[10,9]});
  f.tick(20);
  const send = seat => [a,b][seat].api("lunchEnd",{m,seat,win:!seat,sc:seat ? [14,15] : [15,14],ts:{perfect:21}});
  await send(0);
  assert.equal(a.read().tt.wins,0);
  await send(1); await send(0);
  assert.deepEqual([a.read().tt.wins,a.read().tt.close,a.read().tt.comeback,a.read().tt.perfect],[1,1,1,21]);
  assert.equal((await a.api("lunchStart",{mode:"cpu",mask:3,seat:0})).err,"match");
  await f.ref(a,b,code(),[0,0]);
  f.env.SS_TEST_NOW = "1";
  await f.ref(a,b);
  assert.equal(a.read().tt.wins,1);
});

test("週確定・両種目・降格後の復帰、審判と大会の二重計上を防ぐ", async t => {
  const f = fixture(t), a = await f.user(), b = await f.user(), m = code();
  await Promise.all([f.ref(a,b,m),f.ref(a,b,m)]);
  f.tick(7*86400);
  await a.rk(); await a.rk(); await a.api("ttl");
  const x = a.read();
  assert.equal(x.tt.groups,1);
  assert.equal(x.tt.wins,1);
  division(x,"s",2,{lv:1,to:2,why:"low"});
  division(x,"s",1,{lv:2,to:1,why:"rate"});
  division(x,"d",1);
  const entry = { done:true };
  for (let i=0;i<2;i++) tournament(x,entry,{played:true,official:true,place:1,host:true,entrants:32});
  for (const key of ["bothFirst","returnUp","debut","podium","champion","host32"]) assert.ok(x.titles.includes(key));
  assert.equal(x.tt.cups,1);
});

test("記録の上限と雪辱・連勝、勝利時刻、シーズン最終順位", async t => {
  const f = fixture(t), a = await f.user(), b = await f.user();
  const x = a.read(), y = b.read();
  const opts = { ranked:true, profile:()=>({}) };
  for (let i=0;i<100;i++) {
    const u = { id:code() };
    match({x,y,z:u},["x","z"],["y"],Date.parse("2027-01-01T06:00:00+09:00")/1000,opts);
  }
  assert.ok(x.tt.pairs.length<=32);
  assert.ok(x.titles.includes("streak20") && x.titles.includes("newYear") && x.titles.includes("morning"));
  await f.ref(b,a); await f.ref(a,b);
  assert.ok(a.read().titles.includes("revenge"));
  f.rows.set("lbd:1",{ [a.id]:[2000] });
  f.rows.set("lbp:1",{ [a.id+"+"+b.id]:[2000] });
  f.tick(50*86400);
  const r = await a.api("ttl");
  for (const key of ["season20","seasonFirst","pairFirst"]) assert.ok(r.titles.includes(key));
});

test("本人の申告だけで友達を増やさず、相互の登録とクランの所属を確認", async t => {
  const f = fixture(t), a = await f.user(), b = await f.user();
  const left = "10000001", right = "10000002";
  f.rows.set("fx:"+left,a.id);
  f.rows.set("fx:"+right,b.id);
  a.read().fidx = left;
  b.read().fidx = right;
  a.read().p["ss-friends"] = JSON.stringify([{ id:right },{ id:right }]);
  a.read().cl = "c";
  f.rows.set("clidx",{c:["",1,0,0,20]});
  assert.equal(entry(await a.api("ttl"),"friends30").n,0);
  assert.ok(!a.read().titles?.includes("clanTop"));
  f.rows.set("cl:c",{mem:[{id:a.id}]});
  b.read().p["ss-friends"] = JSON.stringify([{id:left}]);
  for (let i=0;i<2;i++) assert.equal(entry(await a.api("ttl"),"friends30").n,1);
  assert.ok(a.read().titles.includes("clanTop"));
});

test("16週の公開履歴、日替わり、途中で失敗した取引の再実行", async t => {
  const f = fixture(t), a = await f.user(), b = await f.user(), m = code();
  const put = f.storage.put;
  f.storage.put = async (k,v) => {
    if (k === "rd:"+m) throw Error("中断");
    await put(k,v);
  };
  await assert.rejects(f.ref(a,b,m),/中断/);
  assert.equal(a.read().tt.wins,0);
  f.storage.put = put;
  await f.ref(a,b,m);
  for (let i=0;i<30;i++) {
    f.tick(86400);
    await a.api("me"); await a.api("ttl");
  }
  assert.equal(a.read().tt.days,31);
  assert.ok(a.read().titles.includes("daily30"));
  for (let i=0;i<17;i++) { f.tick(7*86400); await f.ref(a,b); }
  assert.equal((await a.api("prof",{self:1})).prof.walk.length,16);
  assert.equal(a.read().tt.wins,18);
  assert.ok(JSON.stringify(a.read().tt).length < 8192);
});

test("再送でカジュアルの勝ちや技を加算しない。技の報告がなくても勝敗を残す", async t => {
  const f = fixture(t), {users,m} = await f.doubles(true);
  const args = {code:m,win:true};
  await users[0].api("rate2",args);
  await users[2].api("rate2",{...args,win:false});
  await users[0].api("rate2",{...args,ts:huge});
  assert.equal(users[0].read().tt.wins,1);
  assert.equal(users[0].read().tt.best,undefined);
  assert.equal(users[0].read().tt.jump,undefined);
});

test("レートが減らない負け（どちらが切ったか分からない時の守り）では連勝を0にしない。ふつうの負けは0にする（12/28）", async t => {
  const f = fixture(t), a = await f.user(), b = await f.user();
  const play = async (s, stopB) => {
    const m = code();
    f.rows.set("rf:" + m, { a: a.id, op: b.id, b: b.id, t: f.now() - 30, started: f.now() - 30, cs: false });
    await a.api("rhb", { m, s, sv: 0, q: 1 }); await b.api("rhb", { m, s: [s[1], s[0]], sv: 1, q: 1 });
    a.read().tt.run = 4; b.read().tt.run = 6;
    if (stopB) { for (let i = 0; i < 3; i++) { f.tick(7); await a.api("rhb", { m, s, sv: 0, q: 1 }); } return a.api("rff", { m }); }
    assert.ok((await a.api("rff", { m })).wait);
    f.tick(17); await a.api("rhb", { m, s, sv: 0, q: 1 }); await b.api("rhb", { m, s: [s[1], s[0]], sv: 1, q: 1 });
    return a.api("rff", { m });
  };
  const r1 = await play([3, 5], false);   // 両方とも合図が届いている：点数が下の a の負け。ただしレートは守る
  assert.equal(r1.win, 0); assert.equal(r1.prot, 1);
  assert.equal(a.read().tt.run, 4);   // 守った負けなので連勝はそのまま
  assert.equal(b.read().tt.run, 7);
  const r2 = await play([5, 3], true);   // b の合図が止まった：b のふつうの負け
  assert.equal(r2.win, 1);
  assert.equal(b.read().tt.run, 0);
  assert.equal(a.read().tt.run, 5);
});
