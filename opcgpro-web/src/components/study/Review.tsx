"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { defensePoint, passes } from "@/lib/study";
import type { MsgGameState } from "@/types/net";

type Point = NonNullable<ReturnType<typeof defensePoint>>;
const button = "min-h-11 rounded-lg border border-white/40 px-3 text-sm font-bold aria-pressed:bg-amber-200 aria-pressed:text-black hover:border-amber-300";
export default function Review({frames,index,seek,initialOpen}:{
  frames:MsgGameState[];index:number;seek:(n:number)=>void;initialOpen:boolean;
}) {
  const [open,toggle] = useState(initialOpen);
  const points = useMemo(()=>frames.flatMap((frame,i)=>{
    const data = defensePoint(frame);
    return data ? [{i,data}] : [];
  }),[frames]);
  const chosen = points.find(p=>p.i===index);
  return <aside className="absolute top-[max(1rem,var(--layout-safe-top,env(safe-area-inset-top)))] right-[max(1rem,var(--layout-safe-right,env(safe-area-inset-right)))] z-[75] max-h-[65dvh] max-w-[min(360px,80vw)] overflow-auto rounded-2xl bg-slate-950/95 p-2 text-sm text-white shadow-xl">
    <button type="button" className={button} onClick={()=>{
      if (!open) seek(chosen?.i ?? points.find(p=>p.i>=index)?.i ?? points[0]?.i ?? index);
      toggle(!open);
    }}>{open?"收起复盘":"关键决策"} · {points.length}</button>
    {open && <div className="flex flex-col gap-3 p-2">
      {!points.length ? <p>未找到可验证的本人领航反击帧。保留完整回放。</p> : <>
        <select className="min-h-11 rounded-lg bg-slate-800 px-2" aria-label="选择反击步骤" value={chosen?.i ?? ""}
          onChange={e=>seek(Number(e.target.value))}>
          <option disabled value="">选择反击步骤</option>
          {points.map(({i,data})=><option value={i} key={i}>第 {data.turn} 回合 · 帧 {i+1} · {data.attack} 攻击</option>)}
        </select>
        {chosen && <TryDefense key={chosen.i} data={chosen.data}/>}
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
