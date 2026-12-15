"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { drills, guardCards, needed, nextDrill, passes, type Attempt } from "@/lib/study";
import { UI_BASE_PATH } from "@/lib/uiRelease";
import { useNetStore } from "@/store/netStore";
import { studyRequest, type Puzzle, type Published } from "@/net/study";
import s from "./Study.module.css";

type Props = {author:boolean;id?:string;power:number;attack:number;next:number};
const valid = (p:number,a:number) => [4000,5000,6000,7000].includes(p) && a%1000===0 && a>=p && a<=p+4000;
const asPuzzle = (power:number,attack:number):Puzzle => valid(power,attack)
  ? {power,attack,next:power+Math.min(2000,4000-attack+power)} : {power:5000,attack:6000,next:7000};
const path = (id:string)=>"/study?id="+encodeURIComponent(id);
export default function Training(props:Props) {
  const account = useNetStore(x=>x.loggedIn?x.account:"");
  const scope = account?"player."+account:"visitor";
  const start = asPuzzle(props.power,props.attack);
  if (valid(start.power,props.next) && props.next+start.attack<=2*start.power+4000) start.next = props.next;
  if (props.author) return account ? <Author key={scope} initial={start}/> :
    <section className={s.panel}><h1>我的题谱</h1><p>用固定笔名发布两击练习，查看完成人数或撤回链接。访客可直接作答。</p>
      <div className={s.row}><Link className={s.primary} href="/home?view=lobby">登录后从大厅进入我的题谱</Link>
        <Link className={s.btn} href="/study?tab=train">先试一道</Link></div></section>;
  return <Course key={scope} scope={scope} id={props.id} initial={valid(props.power,props.attack)?start:undefined}/>;
}

function Course({scope,id,initial}:{scope:string;id?:string;initial?:Puzzle}) {
  const storageKey = "grandumi.guard.v1."+scope;
  const [history,save] = useState<Attempt[]>([]);
  const [ready,setReady] = useState(false);
  const [shared,setShared] = useState<Published>();
  const [error,fail] = useState("");
  const [serial,next] = useState(0);
  const [local,warn] = useState(false);
  const [result,record] = useState<Attempt>();
  useEffect(()=>{
    try {
      const rows:Attempt[] = JSON.parse(localStorage.getItem(storageKey)||"[]");
      if (Array.isArray(rows)) save(rows.filter(r=>Number.isInteger(r?.key) && drills[r.key] && typeof r.ok==="boolean").slice(-60));
    } catch {warn(true);}
    setReady(true);
  },[storageKey]);
  useEffect(()=>{
    if (!id) return;
    const controller = new AbortController();
    async function reload() {
      try {
        const res = await fetch(UI_BASE_PATH+"/api/study?id="+encodeURIComponent(id!),{cache:"no-store",signal:controller.signal});
        if (!res.ok) throw Error(res.status===400 || res.status===404?"此题已撤回、过期或链接无效":"暂时无法确认分享状态");
        const item:Published = await res.json();
        if (!controller.signal.aborted) { setShared(item);fail(""); }
      } catch (e) { if (!controller.signal.aborted) { setShared(undefined);fail((e as Error).message); } }
    }
    void reload();
    const timer = setInterval(reload,15000);
    window.addEventListener("focus",reload);
    return ()=>{controller.abort();clearInterval(timer);window.removeEventListener("focus",reload);};
  },[id]);
  if (error) return <section className={s.panel}><h2>{error}</h2><Link className={s.link} href="/study?tab=train">打开通用训练</Link></section>;
  if (!ready || id && !shared) return <p>正在准备题面…</p>;
  const key = nextDrill(history);
  const [a,b] = drills[key];
  const custom = shared || (serial===0 && initial);
  const q = custom || {power:5000,attack:5000+a*1000,next:5000+b*1000};
  const comparable = history.filter(x=>x.key===key);
  function finish(ok:boolean) {
    if (result) return;
    if (shared && ok && scope!=="visitor") void studyRequest({operation:"solved",id:shared.id}).catch(()=>{});
    const attempt = {key,ok};
    record(attempt);
    if (!custom) {
      try {localStorage.setItem(storageKey,JSON.stringify([...history,attempt].slice(-60)));}
      catch {warn(true);}
    }
  }
  return <>
    <Game key={serial} puzzle={q} finish={finish}/>
    <section className={s.panel}>
      {shared ? <><b>作者 · {shared.author}</b><p>匿名题谱 · {shared.answers} 人完成 · {new Date(shared.expires*1000).toLocaleDateString()} 到期</p></> :
        custom ? <p>同类练习 · 第二击与反击手牌为教学设定，不推测原局后续。</p> :
        <><h2>{comparable.some(x=>!x.ok)?"错题回练":"自适应练习"}</h2>
          <p>本机同条件首答 · 此前通过 {comparable.filter(x=>x.ok).length} / {comparable.length}　{result && (result.ok?"本次通过":"本次待复习")}</p>
          <small>只记录每题第一次尝试。做错后间隔一题重练，连续通过两次再降低优先级。只保留最近 60 条。</small></>}
      {local && <p>本机无法保存进度，仍可继续训练。</p>}
      <div className={s.row}>
        {id?<Link href="/study?tab=train" className={s.primary}>继续练习</Link>:
          <button className={s.primary} disabled={!result} onClick={()=>{
            if (!custom && result) save([...history,result].slice(-60));
            record(undefined);next(serial+1);
          }}>下一题 →</button>}
        {!shared && <Link href={"/study?tab=author&power="+q.power+"&attack="+q.attack+"&next="+q.next} className={s.btn}>编辑分享题</Link>}
      </div>
    </section>
  </>;
}

function Game({puzzle,finish}:{puzzle:Puzzle;finish:(ok:boolean)=>void}) {
  const [used,setUsed] = useState<number[]>([]);
  const [selected,select] = useState<number[]>([]);
  const [route,save] = useState<string[]>([]);
  const [ended,end] = useState(false);
  const {power,attack,next} = puzzle;
  const incoming = used.length?next:attack;
  const current = selected.map(i=>guardCards[i]);
  const total = current.reduce((a,b)=>a+b,0);
  const spent = used.reduce((a,b)=>a+guardCards[b],0);
  const minimum = needed(power,incoming);
  function submit() {
    const ok = passes(power,incoming,current);
    if (ok && !used.length) { setUsed(selected);select([]);return; }
    end(true);
    finish(ok);
    const line = (spent?"首击 +"+spent+" → ":"首击 ") + (spent?"次击 ":"")+"+"+total+
      (ok?" · 两击均挡住，剩余 "+(6000-total-spent):" · 被命中，还需 "+(minimum-total));
    save([line,...route].slice(0,4));
  }
  return <div className={s.split}>
    <section className={s.panel}>
      <small>关键决策　/　规则题</small>
      <h1>挡住连续两击</h1>
      <p>领航每次以 {power} 防守。攻击依次为 {attack}、{next}。每张手牌只能用一次。</p>
      <div className={s.info}>
        <b>{used.length?"第二击":"第一击"} · 攻击 {incoming}</b>
        <div className={s.heroNum}>{power} + {total}</div>
        {spent>0 && <p>第一击已用 +{spent}</p>}
      </div>
      <div className={s.row}>{guardCards.map((value,i)=><button key={i} className={s.btn} disabled={ended || used.includes(i)}
        aria-pressed={selected.includes(i)} onClick={()=>select(selected.includes(i)?selected.filter(j=>j!==i):[...selected,i])}>
        {used.includes(i)?"已用":selected.includes(i)?"✓ ":""}+{value}</button>)}</div>
      <div className={s.row}>
        <button className={s.primary} disabled={ended} onClick={submit}>确认防守</button>
        <button className={s.btn} onClick={()=>{end(false);select([]);setUsed([]);}}>重走一条路线</button>
      </div>
      {ended && <p role="status" className={s.info}>{route[0]}<br/>最省力量的分配　+{needed(power,attack)} → +{needed(power,next)}</p>}
    </section>
    <section className={s.panel}><h2>路线对照</h2>
      <p>防守力量必须高于攻击力量。同值时攻击方获胜。反击加成仅对当前战斗有效。</p>
      {!route.length && <small>完成一条路线后，可以换种分配再试。这里最多保留四条。</small>}
      {route.map((line,i)=><p className={s.info} key={i}>{line}</p>)}
    </section>
  </div>;
}

function Author({initial}:{initial:Puzzle}) {
  const [q,set] = useState(initial);
  const [list,load] = useState<Published[]>([]);
  const [busy,wait] = useState(false);
  const [message,note] = useState("");
  const [link,show] = useState("");
  const epoch = useNetStore(x=>x.connectionEpoch);
  useEffect(()=>{
    let alive = true;
    void studyRequest<Published[]>({operation:"list"}).then(items=>{if(alive) load(items);})
      .catch(e=>{if(alive) note(e.message);});
    return ()=>{alive=false;};
  },[epoch]);
  async function edit(id?:string) {
    if (busy || (id && !confirm("撤回后链接立即失效，确认撤回吗？"))) return;
    wait(true);show("");note("");
    try {
      if (id) {await studyRequest({operation:"withdraw",id});note("已撤回");}
      else {
        const key = await studyRequest<string>({operation:"publish",power:q.power,attack:q.attack,next:q.next});
        show(location.origin+path(key));note("题谱已发布，可复制下方链接。");
      }
      load(await studyRequest<Published[]>({operation:"list"}));
    } catch (e) {note((e as Error).message);}
    finally {wait(false);}
  }
  return <>
    <section className={s.panel}><h1>我的题谱</h1>
      <p>只发布领航力量、两次攻击值与固定反击手牌。系统分配固定笔名，不展示玩家身份、聊天、对局手牌或牌序。</p>
      <div className={s.row}>
        <label>领航力量 <select value={q.power} onChange={e=>{
          const power = Number(e.target.value);set({power,attack:power+1000,next:power+2000});
        }}>{[4000,5000,6000,7000].map(n=><option key={n}>{n}</option>)}</select></label>
        {(["attack","next"] as const).map(k=><label key={k}>{k==="attack"?"第一击":"第二击"} <select value={q[k]}
          onChange={e=>set({...q,[k]:Number(e.target.value)})}>{[0,1,2,3,4].map(n=><option key={n}>{q.power+n*1000}</option>)}</select></label>)}
        <button className={s.primary} disabled={busy||q.attack+q.next>q.power*2+4000} onClick={()=>void edit()}>发布题谱</button>
      </div>
      <p>反击手牌　1000 × 2　2000 × 2　共需 {needed(q.power,q.attack)+needed(q.power,q.next)} / 6000</p>
      <small>每题公开 30 天，最多同时保留 20 题。人数按其他登录账号首次自报通过去重，仅供参考。</small>
      <p role="status">{message}</p>
      {link && <input value={link} readOnly aria-label="分享链接" onFocus={e=>e.target.select()}/>}
    </section>
    <section className={s.panel}><h2>{list[0]?"作者 · "+list[0].author:"已发布"}　{list.length} / 20</h2>
      {list.map(item=><div className={s.row} key={item.id}>
        <Link href={path(item.id)} className={s.link}>{item.power} 防守 · {item.attack} → {item.next}</Link>
        <span>{item.answers} 人完成 · {new Date(item.expires*1000).toLocaleDateString()} 到期</span>
        <button className={s.btn} onClick={async()=>{
          const url = location.origin+path(item.id); show(url);
          try {await navigator.clipboard.writeText(url);note("已复制链接");} catch {note("请手动复制链接");}
        }}>复制链接</button>
        <button disabled={busy} className={s.btn} onClick={()=>void edit(item.id)}>撤回</button>
      </div>)}
    </section>
  </>;
}
