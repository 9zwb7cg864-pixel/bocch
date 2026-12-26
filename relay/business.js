// acct DO 内だけで購入者を突合する。レスポンスには集計値だけを載せる。
const date = t => new Date(t*1000+32400000).toISOString().slice(0,10);
const valid = d => typeof d==="string" && /^20\d\d-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d)) && date(Date.parse(d)/1000)===d;
const kinds = ["サーバー","データベース","AI","ドメイン","決済手数料","ストア手数料","広告宣伝","外注","ソフトウェア","その他","返金","広告収益","スポンサー収益","イベント","更新","新商品","キャンペーン","SNS","障害"];
export function record(x) {
  const i=kinds.indexOf(x?.kind);
  if(i<0 || !valid(x.day) || !Number.isSafeInteger(x.yen) || x.yen<0 || x.yen>1e10) return;
  if(i>=13 && (!valid(x.end)||x.end<x.day || ![x.from,x.to].every(t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) || x.end===x.day && x.to<x.from)) return;
  return {kind:x.kind,day:x.day,monthly:i<10 && x.monthly===true,yen:i<13?x.yen:0,
    ...(i>=13?{end:x.end,from:x.from,to:x.to}:{}),note:String(x.note||"").slice(0,160)};
}

export function ingest(index,key,r) {
  if(index.has(key)) return;
  const apple=key.startsWith("e:iap:");
  if(r?.sb || r?.live===false) return;
  if(!r?.id || !Number.isSafeInteger(r.t) || !Number.isSafeInteger(r.yen) || r.yen<=0 ||
     !/^(p120|p610|p1220|p3060|p6100|bp960|st480|pass)$/.test(r.pack) ||
     !(apple && r.sb===0 || !apple && r.live===true)) {
    index.set(key,null);
    return;
  }
  index.set(key,{day:date(r.t),t:r.t,id:r.id,pack:r.pack,yen:r.yen,gem:r.gem||0,apple});
}
export function sales(index,ranges,exclude=[]) {
  const rows=[...index.values()].filter(r=>r&&!exclude.includes(r.id)).sort((a,b)=>a.t-b.t);
  const first=new Map(),daily={},products={},periods=[],frequency=new Map();
  let second=0,third=0,delay=0;
  function add(s,r,isFirst) {
    s.amount+=r.yen; s.count++; if(s.ids.has(r.id))s.repeat.add(r.id);s.ids.add(r.id); s.gems+=r.gem;
    if(isFirst){s.newPay++;s.initial+=r.yen;}
    if(r.apple)s.ios+=r.yen;
    s.prices.push(r.yen);
  }
  const empty=()=>({amount:0,count:0,newPay:0,initial:0,gems:0,ios:0,ids:new Set(),repeat:new Set(),prices:[]});
  function finish({ids,repeat,prices,...s}) {
    prices.sort((a,b)=>a-b);
    const n=prices.length;
    return {...s,repeat:repeat.size,payers:ids.size,median:n?(prices[(n-1)>>1]+prices[n>>1])/2:null};
  }
  const total=empty();
  for(const r of rows){
    const fresh=!first.has(r.id);
    if(fresh)first.set(r.id,r.t);
    r.fresh=fresh;
    const n=(frequency.get(r.id)||0)+1;
    frequency.set(r.id,n);
    if(n===2){second++;delay+=Math.floor((Date.parse(r.day)-Date.parse(date(first.get(r.id))))/86400000);}
    if(n===3)third++;
    add(products[r.pack+"/"+r.yen]??=empty(),r,fresh);
    add(total,r,fresh);
    add(daily[r.day]??=empty(),r,fresh);
  }
  for(const d in daily)daily[d]=finish(daily[d]);
  for(const [a,b] of ranges){
    const s=empty(),freq=new Map(),p={},byDay={};
    let second=0,third=0;
    for(const r of rows){
      if(r.day<a||r.day>b)continue;
      add(s,r,r.fresh);
      const n=(freq.get(r.id)||0)+1;freq.set(r.id,n);
      if(n===2)second++;
      if(n===3)third++;
      const k=r.pack+"/"+r.yen;
      add(p[k]??=empty(),r,r.fresh);
      const dd=byDay[r.day]??={};
      dd[k]=(dd[k]||0)+r.yen;
    }
    for(const k in p)p[k]=finish(p[k]);
    periods.push({...finish(s),second,third,products:p,byDay});
  }
  for(const k in products)products[k]=finish(products[k]);
  return {daily,periods,products,second,third,delay:second?delay/second:null,total:finish(total),start:rows[0]?.day,unknown:[...index.values()].filter(x=>!x).length};
}

// 冷起動時の再構築は1リクエスト128件。カーソルや決済キーは外に出さない。
export async function business(obj,b,J,now) {
  const st=obj.ctx.storage;
  if(b.edit){
    return J(await st.transaction(async tx=>{
      const book=await tx.get("biz:book")||{rev:0,items:[],threshold:30};
      if(book.rev!==b.rev)return {error:"他の更新があります。再読込してください"};
      const i=b.edit.index,x=record(b.edit.item);
      if(Number.isInteger(b.edit.threshold)&&b.edit.threshold>=1&&b.edit.threshold<=100)book.threshold=b.edit.threshold;
      else if(!Number.isInteger(i)||i<0||i>book.items.length||(!x&&!b.edit.remove))return {error:"入力を確認してください"};
      else if(b.edit.remove)book.items.splice(i,1);
      else book.items[i]=x;
      if(new TextEncoder().encode(JSON.stringify(book)).length>100000)return {error:"台帳容量不足"};
      book.rev++;
      await tx.put("biz:book",book);
      return {ok:true};
    }));
  }
  if(!Array.isArray(b.ranges)||b.ranges.length>8||!b.ranges.every(r=>Array.isArray(r)&&r.length===2&&r.every(valid)&&r[0]<=r[1]))return J({},400);
  const c=obj.biz??={index:new Map()};
  if(!c.done){
    const cursor=c.after;
    const page=await st.list({prefix:"e:",...(cursor?{startAfter:cursor}:{}),limit:128});
    if(c.after===cursor){
      for(const [k,r] of page){ingest(c.index,k,r);c.after=k;}
      c.done=page.size<128;
    }
    if(!c.done)return J({pending:true});
  }
  const book=await st.get("biz:book")||{rev:0,items:[],threshold:30};
  const key=JSON.stringify([c.index.size,b.ranges,obj.env.BIZ_EXCLUDE]);
  if(c.key!==key){
    c.summary=sales(c.index,b.ranges,String(obj.env.BIZ_EXCLUDE||"").split(","));
    c.key=key;
  }
  return J({book,kinds,now,...c.summary});
}
