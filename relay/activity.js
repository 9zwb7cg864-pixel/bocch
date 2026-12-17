// 初回訪問とは別にプレイ開始を数える。旧版の p: は既存端末の判定にだけ使う。
export async function activity(st,put,D,T,b,d,day,app,mode,country) {
  const step=["launch","shop","detail","buy","checkout"].includes(b.step)?b.step:null;
  if(step){
    const k="stage:"+d;
    const v=await st.get(k);
    const stages=v?.day===day?v:{day};
    D.steps=true;
    D["events_"+step]=(D["events_"+step]||0)+1;
    if(!stages[step]){
      D["users_"+step]=(D["users_"+step]||0)+1;
      stages[step]=1;put[k]=stages;
    }
  }
  if(!b.start&&!b.finish)return;
  if(typeof b.match!=="string"||!/^[a-z0-9]{8,32}$/.test(b.match||""))return;
  const key="play:"+d;
  const v=await st.get(key)||{};
  const f=b.start?"start":"finish";
  const recent=v[f]||[];
  if(recent.includes(b.match))return "duplicate";
  v[f]=[b.match,...recent.slice(0,7)];
  put[key]=v;
  if(b.finish){
    if(v.last===day){
      const bin=n=>[0,1,3,5,10,20,50,Infinity].findIndex(x=>n<=x);
      const before=bin(v.games);
      D.dist[before]--;
      D.dist[bin(++v.games)]++;
    }
    if(["cpu","cpu2","rand","fr","fr4"].includes(mode)&&typeof b.win==="boolean"){
      const score=(D.balance??={})[mode]??={n:0,w:0};
      score.n++;score.w+=Number(b.win);
    }
    D.entries=(D.entries||0)+1;
    if(b.g&&["cpu","cpu2","rand","fr","fr4"].includes(mode))D["done_"+mode]=(D["done_"+mode]||0)+1;
    return;
  }
  D.starts=(D.starts||0)+1;
  const hour=new Date(Date.now()+32400000).getUTCHours();
  if(v.last!==day)v.hours=0;
  if(!(v.hours & (1<<hour))){
    D["hour_"+hour]=(D["hour_"+hour]||0)+1;
    v.hours|=1<<hour;
  }
  if(v.last===day)return;
  (D.dist??=Array(8).fill(0))[0]++;
  v.games=0;
  const os=["Android","iOS","Mac","Windows","Linux"].includes(b.os)?b.os:"不明";
  const cc=/^[A-Z]{2}$/.test(country)?country:"XX";
  for(const k of ["os_"+os,"country_"+cc])D[k]=(D[k]||0)+1;
  T.since??=day;
  D.active=(D.active||0)+1;
  D.apps=(D.apps||0)+Number(app);
  const gap=old=>Math.round((Date.parse(day)-Date.parse(old))/86400000);
  if(!v.last){
    T.tracked=(T.tracked||0)+1;
    if(!await st.get("p:"+d)){
      v.first=day;
      const src=await st.get("x:"+d);
      v.groups=["国/"+cc,"環境/"+(app?"iOSアプリ":"Web"),"OS/"+os,
        "流入/"+(["yt","tt","x","ig","igs","gs","ln","dr","sn","o","sr","nt","dc","rd","hn"].includes(src)?src:"不明")];
      D.fresh=(D.fresh||0)+1;
    }
  }else{
    const n=gap(v.last);
    if(n>=8)D.back=(D.back||0)+1;
    if(n<=90)D["gap_"+n]=(D["gap_"+n]||0)+1;
  }
  if(v.first&&gap(v.first)<=90){
    const k="playco:"+v.first,c=await st.get(k)||{};
    const n=gap(v.first);
    c[n]=(c[n]||0)+1;
    if([0,1,2,3,7,14,30,60,90].includes(n))for(const group of v.groups||[]){
      const g=(c.groups??={})[group]??={};
      g[n]=(g[n]||0)+1;
    }
    // 90日窓内の最終プレイ日分布。各端末は常に1つの区分に属する。
    c.last??={};
    if(v.last){
      const prev=gap(v.first)-gap(v.last);
      if(c.last[prev])c.last[prev]--;
    }
    c.last[n]=(c.last[n]||0)+1;
    put[k]=c;
  }
  v.last=day;
}
