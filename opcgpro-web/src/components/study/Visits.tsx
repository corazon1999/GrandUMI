"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import CardArtImage from "@/components/ui/CardArtImage";
import LearnEntry from "@/components/home/LearnEntry";
import { HOME_DECK_TEMPLATES } from "@/data/homeEditorial.mjs";
import { loadAllDecks } from "@/data/DeckMapper";
import { UI_BASE_PATH } from "@/lib/uiRelease";
import { openingOdds, percent, passes } from "@/lib/study";
import { publishedMetaDecks } from "@/lib/publishedMetaDeck";
import { useNetStore, type SelectedDeck } from "@/store/netStore";
import type { MsgLobbyActivity } from "@/types/net";
import PracticeLink, { makeDeck } from "./PracticeLink";
import s from "./Study.module.css";

type RefCard = {code:string;name:string;cost:string;art:string;property:string;power:number};
const modes = [
  ["ranked","排位","标准与超限 · 赛季积分"],["casual","休闲","标准与超限 · 自由试牌"],
  ["expansion","新卡扩展","体验新卡环境"],["hex","海克斯","强化效果与特殊规则"],
] as const;
function Hand({cards}:{cards:RefCard[]}) {
  return <div className={s.hand}>{cards.map(c=><Link key={c.code} href={"/card/"+c.code} title={c.code+" "+c.name}>
    <CardArtImage art={"/sprites-thumb/"+c.code.split("-")[0]+"/"+c.code+".webp"} fallbackImage={c.art} alt={c.name} sizes="120px" eager/><span>{c.cost} · {c.name}</span>
  </Link>)}</div>;
}

export function Lobby({cards}:{cards:RefCard[]}) {
  const [data,setData] = useState<MsgLobbyActivity["modes"]>();
  const [updated,stamp] = useState("");
  const [error,fail] = useState(false);
  const logged = useNetStore(x=>x.loggedIn);
  useEffect(()=>{
    const controller = new AbortController();
    async function refresh() {
      try {
        const res = await fetch(UI_BASE_PATH+"/api/study",{cache:"no-store",signal:controller.signal});
        if (!res.ok) throw Error();
        const body:MsgLobbyActivity = await res.json();
        if (!controller.signal.aborted) {
          setData(body.modes); stamp(new Date().toLocaleTimeString()); fail(false);
        }
      } catch { if (!controller.signal.aborted) fail(true); }
    }
    void refresh();
    const handle = setInterval(refresh,15000);
    return ()=>{controller.abort();clearInterval(handle);};
  },[]);
  return <>
    <section className={s.banner}>
      <div className={s.stack}>
        <small>公开大厅　/　绿色米霍克</small><h1>这手，留不留？</h1>
        <p>先手，五张牌。试一次起手，再换对手看防守差别。</p>
        <div className={s.row}><Link className={s.gold} href="/study?tab=first">免登录试一手 →</Link>
          <Link className={s.btn} href="/study?tab=train">练反击</Link></div>
      </div>
      <Hand cards={cards}/>
    </section>
    <div className={s.split}>
      <section className={s.panel}>
        <h2>正在对战</h2>
        <small>{error?"动态暂不可用，仍可选择模式":updated?"更新于 "+updated+" · 每 15 秒更新":"正在读取大厅…"}</small>
        {modes.map(([mode,title,info])=><div className={s.row} key={mode}>
          <div className="flex-1 min-w-36"><h3>{title}</h3><small>{info}</small></div>
          <div>{!error && data?.[mode]?<><b>{data[mode].rooms}</b> 桌 · <b>{data[mode].matching}</b> 人匹配</>:"—"}</div>
          <Link prefetch={false} className={s.btn} href={"/home?view=lobby&queue="+(mode==="casual"?"casualStandard":mode)}>
            {logged?"进入":"登录进入"}</Link>
        </div>)}
        <small>人数按模式汇总。进入后可确认卡池与禁限表，再选择卡组。</small>
      </section>
      <div className={s.stack}>
        <section className={s.panel}>
          <h2>先练一局</h2>
          <Link className={s.btn} href="/home?view=history&source=cloud">从我的云录像续局 →</Link>
          <small>选一场已结束的对局，从关键决策进入双控练习。暗牌会重新抽样，AI 建议可以试走和回退。</small>
          <div className={s.row}><Link className={s.primary} href="/home?view=lobby&mode=practice">双控练习与续局</Link>
            <Link className={s.btn} href="/home?view=lobby&mode=bot">AI 对战</Link></div>
          <LearnEntry/>
        </section>
        <section className={s.panel}><h2>赛场与环境</h2>
          <div className={s.row}><Link href="/home?view=stats" className={s.btn}>查对阵</Link>
            <Link href="/tournaments/results" className={s.btn}>看战报</Link>
            <Link href="/home?view=tournaments" className={s.btn}>赛事大厅</Link></div></section>
      </div>
    </div>
  </>;
}

export function FirstHand({cards}:{cards:RefCard[]}) {
  const account = useNetStore(x=>x.loggedIn ? x.account : "");
  const key = "grandumi.opening.v1."+account;
  const [choice,choose] = useState("");
  const [copies,setCopies] = useState(4);
  const [slash,toggle] = useState(true);
  const [counter,answer] = useState<number>();
  useEffect(()=>{
    let saved = "";
    try {saved = localStorage.getItem(key) || "";} catch { /* 访客可仅在本页答题 */ }
    choose(["keep","swap"].includes(saved)?saved:"");
  },[key]);
  function pick(value:string) {
    choose(value);
    try {localStorage.setItem(key,value);} catch { /* 不阻止作答 */ }
  }
  const template = HOME_DECK_TEMPLATES.find(t=>t.id==="green-mihawk")!;
  const deck = makeDeck(template.leader,template.title+" · 棺船 × "+copies,
    template.entries.flatMap(([code,count])=>Array<string>(code==="OP14-039"?copies:code==="OP12-030"?6-copies:count).fill(code)),"米霍克");
  const power = slash?6000:5000;
  return <>
    <section className={s.banner}>
      <div className={s.stack}><small>01　/　起手取舍 · 策略示例</small>
        <h1>这手，留不留？</h1><p>绿色米霍克 · 你先手，第一回合只有 1 张咚可用。点击卡图查看效果。</p>
        <div className={s.row}><button className={s.gold} onClick={()=>pick("keep")}>保留五张</button>
          <button className={s.btn} onClick={()=>pick("swap")}>全部换掉</button>
          {choice && <button className={s.btn} onClick={()=>pick("")}>重做</button>}</div>
      </div><Hand cards={cards}/>
    </section>
    {choice && <section className={s.panel} aria-live="polite">
      <h2>{choice==="keep"?"保留 · 第一回合有事可做":"换手 · 放弃确定的开局"}</h2>
      <p>{choice==="keep"?"1 费棺船在这位领航下可以抽一张，随后还有 2 费强尼和 3 费人类金刚钻。":"换掉两张高费牌有机会让曲线更顺，但同时失去棺船和两张低费角色。重新洗牌后再次见到棺船的机会只有 35.3%。"}</p>
      <div className={s.row}><Link className={s.link} href="/card/OP14-039">查看棺船</Link>
        <Link className={s.link} href="/card/OP14-020">查看米霍克</Link></div>
    </section>}
    <div className={s.split}>
      <section className={s.panel}><h2>02　改变配比</h2>
        <p>50 张主卡，棺船与 8 费阻挡者合计 6 张。起手五张至少见一张棺船的概率</p>
        <div className={s.heroNum}>{percent(openingOdds(50,copies)!.one)}</div>
        <div className={s.row}>{[2,3,4].map(n=><button key={n} className={s.btn} aria-pressed={copies===n} onClick={()=>setCopies(n)}>
          棺船 × {n}</button>)}</div>
        <p>原版 35.3%　减少 {(100*(openingOdds(50,4)!.one-openingOdds(50,copies)!.one)).toFixed(1)} 个百分点</p>
        <small>均匀随机，不放回。未计换手、检索与后续抽牌。</small>
        <div className={s.row}><PracticeLink className={s.primary} plan={{deck,goFirst:true}}>带这套练 →</PracticeLink>
          <Link className={s.btn} href="/home?view=builder&template=green-mihawk">编辑原版副本</Link></div>
      </section>
      <section className={s.panel}><h2>03　换一个对手</h2>
        <div className={s.row}>{[true,false].map(x=><button key={String(x)} className={s.btn} aria-pressed={slash===x}
          onClick={()=>{toggle(x);answer(undefined);}}>{x?"佐罗 · 斩":"路飞 · 打"}</button>)}</div>
        <p>对手以 6000 攻击。米霍克当前 {power}，只用手牌反击，最少需要多少？</p>
        <div className={s.row}>{[0,1000,2000].map(n=><button className={s.btn} aria-pressed={counter===n} key={n} onClick={()=>answer(n)}>+{n}</button>)}</div>
        {counter!==undefined && <p className={s.info}>{!passes(power,6000,[counter])?"仍会命中。同力量时攻击方胜。":counter===7000-power?"刚好挡住。":"可以挡住，还能少用 1000。"}</p>}
        <details><summary>查看力量来源</summary>米霍克基础力量 5000。对方领航有斩属性时加 1000。<Link className={s.link} href={"/card/"+(slash?"OP01-001":"ST01-001")}>对方领航 ↗</Link></details>
        <Link className={s.link} href={"/study?tab=train&power="+power+"&attack=6000"}>连续两击练习 →</Link>
      </section>
    </div>
  </>;
}

function useOptions(c:RefCard) {
  const account = useNetStore(x=>x.loggedIn?x.account:"");
  const [options,set] = useState<SelectedDeck[]>([]);
  const [loading,busy] = useState(true);
  useEffect(()=>{
    const controller = new AbortController();
    const base = HOME_DECK_TEMPLATES.filter(t=>t.leader===c.code).map(t=>makeDeck(c.code,"模板 · "+t.title,
      t.entries.flatMap(([code,n])=>Array<string>(n).fill(code)),c.name,c.art));
    try {
      for (const d of Object.values(loadAllDecks()))
        if (d.leader===c.code && d.cards.length===50) base.push(makeDeck(c.code,"本机 · "+d.name,d.cards,c.name,c.art));
    } catch { /* 本机存储不可用时仍提供模板 */ }
    set(base);busy(true);
    void publishedMetaDecks(c.code,undefined,controller.signal).then(async rows=>{
      const row = rows.find(r=>r.leader===c.code && r.signature);
      if (!row) return;
      const [deck] = row.cards ? [row] : await publishedMetaDecks(c.code,row.signature,controller.signal);
      if (!controller.signal.aborted && deck?.leader===c.code && deck.cards?.length===50)
        set([...base,makeDeck(c.code,"公开 · "+deck.title,deck.cards,c.name,c.art)]);
    }).catch(()=>{}).finally(()=>{if(!controller.signal.aborted) busy(false);});
    return ()=>controller.abort();
  },[account,c]);
  return {options,loading};
}

export function Pair({leader,opponent}:{leader:RefCard;opponent:RefCard}) {
  const left = useOptions(leader), right = useOptions(opponent);
  const [a,setA] = useState(0), [b,setB] = useState(0), [first,go] = useState(true);
  const power = leader.power+(leader.code==="OP14-020"&&opponent.property.includes("斩")?1000:0);
  const supported = power>=4000 && power<=7000 && power%1000===0;
  return <section className={s.panel}>
    <h1>对阵练习</h1>
    {[leader,opponent].map((c,i)=>{
      const {options,loading} = i?right:left;
      return <div className={s.row} key={i}>
        <Link href={"/card/"+c.code} className="w-20"><CardArtImage art={c.art} alt={c.name} fallbackImage={"/sprites-thumb/"+c.code.split("-")[0]+"/"+c.code+".webp"} className="w-full rounded-lg"/></Link>
        <div className="flex-1"><b>{i?"对手":"我方"} · {c.name}</b><p>{c.code} · {c.property} · {c.power}</p></div>
        {options.length?<select aria-label={i?"对手卡组":"我方卡组"} value={i?b:a} onChange={e=>(i?setB:setA)(Number(e.target.value))}>
          {options.map((d,j)=><option key={j} value={j}>{d.name}</option>)}</select>:<p>{loading?"正在查找牌表…":"缺少完整牌表"}</p>}
      </div>;
    })}
    <div className={s.row}><button className={s.btn} aria-pressed={first} onClick={()=>go(true)}>我方先手</button>
      <button className={s.btn} aria-pressed={!first} onClick={()=>go(false)}>对方先手</button>
      {left.options[a] && right.options[b] && <PracticeLink className={s.primary}
        plan={{deck:left.options[a],opponent:right.options[b],goFirst:first}}>使用两副牌练习</PracticeLink>}</div>
    <p className={s.info}>仅使用完整模板、本人保存的卡组或公开牌表。双方缺少牌表时可以先练反击。练习按自由卡池重新校验。</p>
    <Link className={s.link} href={supported?"/study?tab=train&power="+power+"&attack="+(power+1000):"/study?tab=train"}>
      {supported?"以 "+power+" 力量练习防守（仅计面板和米霍克属性修正）":"通用反击练习"} →</Link>
  </section>;
}
