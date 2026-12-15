"use client";
import { useState } from "react";
import type { CardData } from "@/types/card";
import { openingOdds, percent } from "@/lib/study";
import PracticeLink, { makeDeck } from "./PracticeLink";

type Entry = {card:CardData;count:number};
export default function DeckLab({leader,entries}:{leader:CardData;entries:Entry[]}) {
  const [target,setTarget] = useState("OP14-039");
  const [swap,setSwap] = useState("OP12-030");
  const [diff,setDiff] = useState(0);
  const a = entries.find(x=>x.card.number===target) || entries[0];
  const b = entries.find(x=>x!==a && x.card.number===swap) || entries.find(x=>x!==a);
  const total = entries.reduce((sum,x)=>sum+x.count,0);
  const base = openingOdds(total,a.count,b?.count);
  if (!base) return <p className="text-sm text-on-surface-muted">构筑实验室 · 当前 {total}/50，补齐主卡后显示概率。</p>;
  const shift = b && a.count+diff>=0 && b.count-diff>=0 && a.count+diff<=4 && b.count-diff<=4 ? diff : 0;
  const trial = openingOdds(total,a.count+shift,(b?.count || 0)-shift)!;
  const deck = makeDeck(leader.number,"实验副本 · "+a.card.name+" × "+(a.count+shift),
    entries.flatMap(x=>Array<string>(x.count+(x===a?shift:x===b?-shift:0)).fill(x.card.number)),leader.name,leader.sprite);
  return <section className="flex flex-col gap-3 rounded-xl border border-outline bg-surface-subtle p-4 text-sm text-on-surface">
    <strong>构筑实验室 · 首抽五张</strong>
    <div className="flex flex-wrap gap-3">
      {[a,b].map((entry,i)=>entry && <label key={i} className="min-w-0 flex-1 basis-48">{i===0?"目标牌":"对换牌"}
        <select className="mt-1 min-h-11 w-full rounded border border-outline bg-surface px-2" value={entry.card.number}
          onChange={e=>{setDiff(0);(i===0?setTarget:setSwap)(e.target.value);}}>
          {entries.filter(x=>i===0 || x!==a).map(x=><option value={x.card.number} key={x.card.number}>
            {x.card.number} {x.card.name} ×{x.count}</option>)}
        </select></label>)}
    </div>
    {b && <div className="flex flex-wrap gap-2">{[0,1,2,3,4].map(n=>{
      const other = b.count+a.count-n;
      return <button type="button" className="min-h-11 rounded-lg border border-outline px-3 aria-pressed:bg-primary aria-pressed:text-on-primary disabled:opacity-40"
        key={n} aria-pressed={a.count+shift===n} disabled={other<0||other>4}
        onClick={()=>setDiff(n-a.count)}>{n} + {other}</button>;
    })}<button type="button" className="min-h-11 px-2 underline" onClick={()=>setDiff(0)}>恢复原版</button></div>}
    <p>至少一张目标牌　<b>{percent(base.one)} → {percent(trial.one)}</b>
      {b && <>　两种都有　<b>{percent(base.both)} → {percent(trial.both)}</b></>}</p>
    <p className="text-xs text-on-surface-muted">50 张等概率不放回，不计检索。没抽中就全换并重新洗牌，命中率为 {percent(trial.redraw)}。配比只用于练习副本。</p>
    <PracticeLink plan={{deck}} className="min-h-11 rounded-lg bg-primary px-4 font-bold text-on-primary">带这套练 →</PracticeLink>
  </section>;
}
