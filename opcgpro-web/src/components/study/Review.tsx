"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { defensePoint, passes } from "@/lib/study";
import { decisionFrame, decisionNote } from "@/lib/replayTactics";
import { ReplayLink } from "./PracticeLink";
import type { MsgGameState } from "@/types/net";

type Point = NonNullable<ReturnType<typeof defensePoint>>;
const button = "min-h-11 rounded-lg border border-white/40 px-3 text-sm font-bold aria-pressed:bg-amber-200 aria-pressed:text-black hover:border-amber-300";
export default function Review({frames,index,seek,initialOpen,replayId,close}:{
  frames:MsgGameState[];index:number;seek:(n:number)=>void;initialOpen:boolean;replayId:string|null;close:()=>void;
}) {
  const [open,toggle] = useState(initialOpen);
  const points = useMemo(()=>frames.flatMap((frame,i)=>{
    const data = defensePoint(frame);
    const phase = frame.phase==="Main"?"主要":frame.phase==="Block"?"阻挡":"反击";
    return decisionFrame(frame) || data ? [{i,data,frame,phase}] : [];
  }),[frames]);
  const chosen = points.find(p=>p.i===index);
  return <aside className="absolute top-[max(1rem,var(--layout-safe-top,env(safe-area-inset-top)))] right-[max(1rem,var(--layout-safe-right,env(safe-area-inset-right)))] z-[75] max-h-[65dvh] max-w-[min(360px,80vw)] overflow-auto rounded-2xl bg-slate-950/95 p-2 text-sm text-white shadow-xl">
    <button type="button" className={button} onClick={()=>{
      if (!open) seek(chosen?.i ?? points.find(p=>p.i>=index)?.i ?? points[0]?.i ?? index);
      if (open) close();
      toggle(!open);
    }}>{open?"收起复盘":"关键决策"} · {points.length}</button>
    {open && <div className="flex flex-col gap-3 p-2">
      {!points.length ? <p>未找到可验证的本人决策帧。保留完整回放。</p> : <>
        <select className="min-h-11 rounded-lg bg-slate-800 px-2" aria-label="选择决策步骤" value={chosen?.i ?? ""}
          onChange={e=>seek(Number(e.target.value))}>
          <option disabled value="">选择决策步骤</option>
          {points.map(({i,data,phase,frame})=><option value={i} key={i}>第 {frame.turnCount} 回合 · 帧 {i+1} · {phase}{data?" "+data.attack:""}</option>)}
        </select>
        {chosen && decisionFrame(chosen.frame) && <>
          <section className="rounded-xl border border-teal-400/40 bg-teal-900/25 p-3 leading-relaxed">
            <b className="text-teal-200">面板推演 · 当前可见信息</b>
            <p>{decisionNote(chosen.frame)}</p>
            <small>仅算常规力量与咚，不计连锁、额外效果或对手暗牌。</small>
          </section>
          {replayId ? <>
            <ReplayLink className={button+" bg-amber-200 text-slate-950"} plan={{replayId,tick:chosen.frame.tick,turn:chosen.frame.turnCount,phase:chosen.phase}}/>
            <small>需本人云录像。暗牌重新抽样，可在模拟桌中进行 AI 战术分析、试走和回退。</small>
          </> : <small>本机录像未关联云录像，可继续面板推演。</small>}
        </>}
        {chosen?.data && <TryDefense key={chosen.i} data={chosen.data}/>}
      </>}
    </div>}
  </aside>;
}

function TryDefense({data}:{data:Point}) {
  const [selected,set] = useState<number[]>([]);
  const [done,answer] = useState(false);
  const {power,attack,counters} = data;
  const values = selected.map(i=>counters[i]);
  const shareable = power>=4000 && power<=7000 && power%1000===0 && attack%1000===0 && attack<=power+4000;
  const params = "&power="+power+"&attack="+attack;
  return <>
    <b>对方 {attack} · 我方 {power}</b>
    <p>当时的手牌反击值。试着挡下这一击，仅比较面板力量，不计事件与额外效果。</p>
    <div className="flex flex-wrap gap-2">{counters.map((n,i)=><button key={i} className={button} aria-pressed={selected.includes(i)}
      onClick={()=>{answer(false);set(selected.includes(i)?selected.filter(j=>j!==i):[...selected,i]);}}>+{n}</button>)}
      {!counters.length && <p>这一步没有可用的正反击值。</p>}</div>
    <button className={button} onClick={()=>answer(true)}>验证分配</button>
    {done && <p role="status" className="text-amber-200">合计 {power+values.reduce((a,b)=>a+b,0)} · {passes(power,attack,values)?"挡住攻击":"仍被命中，防守需严格高于攻击"}</p>}
    <Link className="underline" href={"/study?tab=train"+(shareable?params:"")}>{shareable?"用这组力量练两击":"练通用反击题"}</Link>
    {shareable && <Link className="underline" href={"/study?tab=author"+params}>用公开力量编题 · 不含录像</Link>}
  </>;
}
