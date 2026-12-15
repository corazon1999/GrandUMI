import type { MsgGameState } from "../types/net";

export function decisionFrame(f:MsgGameState) {
  if (f.viewerKind!=="player" || f.practice || f.isGameOver || f.pendingPrompt ||
    f.matchKind==="Tournament" || f.matchKind==="Hex" || f.openingStage!=="Playing" ||
    f.turnCount<1 || !Number.isSafeInteger(f.tick) || f.my.handCardNumbers.length!==f.my.handCount) return false;
  return f.currentTurn ? f.phase==="Main" && !f.battle : !!f.battle && ["Block","Counter"].includes(f.phase);
}

// 每个力量区间保留最少耗牌的组合。同耗牌时优先少溢出，避免吃掉下一次防守资源。
export function counterPlan(counters:number[], gap:number) {
  let table = new Map<number,number[]>([[0,[]]]);
  for (const value of counters) {
    if (!Number.isFinite(value) || value<=0) continue;
    const next = new Map(table);
    for (const [sum,used] of table) {
      if (sum>gap) continue;
      const total = sum+value;
      if ((next.get(total)?.length ?? Infinity)>used.length+1) next.set(total,[...used,value]);
    }
    table=next;
  }
  return [...table].filter(([sum])=>sum>gap).sort(([a,x],[b,y])=>x.length-y.length || a-b)[0]?.[1];
}

// 在咚的预算内最大化能打平领航的攻击次数，再比较对手所需的总千位反击值。
export function attackPlan(powers:number[], target:number, budget:number) {
  type Plan = { hits:number; pressure:number; used:number; counts:number[] };
  const root:Plan = {hits:0,pressure:0,used:0,counts:[]};
  const better = (a:Plan,b:Plan)=> b.hits-a.hits || b.pressure-a.pressure || a.used-b.used;
  let paths = [root];
  for (const power of powers.slice(0,6)) {
    const next = new Map<number,Plan>();
    for (const path of paths) {
      for(let n=0;n<=Math.min(10,budget)-path.used;n++) {
        const diff=power+1000*n-target;
        const candidate = {hits:path.hits+Number(diff>=0),pressure:path.pressure+Math.max(0,Math.floor(diff/1000)+1)*1000,
          used:path.used+n,counts:[...path.counts,n]};
        const prev=next.get(candidate.used);
        if(!prev || better(candidate,prev)<0) next.set(candidate.used,candidate);
      }
    }
    paths=[...next.values()];
  }
  return paths.sort(better)[0] || root;
}

export function decisionNote(f:MsgGameState) {
  if (!decisionFrame(f)) return "";
  const {my,opponent,battle:b}=f;
  if (b) {
    const attacker=b.attackerCardId===opponent.leaderId?opponent.leaderPower:
      opponent.fieldCards.find(c=>c.id===b.attackerCardId)?.powerCurrent;
    const id=b.blockerCardId || (!b.targetIsLeader && b.targetCardId);
    const defender=id?my.fieldCards.find(c=>c.id===id)?.powerCurrent:my.leaderPower;
    if (attacker==null || defender==null) return "缺少完整面板，可回看战斗过程。";
    const gap=attacker+b.attackerBonus-defender-b.defenderBonus;
    const plan=counterPlan(my.handCardCounters ?? [],gap);
    if (gap<0) return "当前力量足够防守，可以保留手牌。";
    return (my.lifeCount===0 && !id?"零生命，领航需避免命中。":"") +
      (plan ? "仅按手牌反击值，最少用 "+plan.length+" 张（"+plan.join(" + ")+"），还剩 "+(my.handCount-plan.length)+" 张。":
        "只用手牌反击值无法防住，检查"+(f.phase==="Block"?"阻挡或":"")+"反击事件。");
  }
  const units = [...(my.leaderCanAttack?[{name:"领航",power:my.leaderPower}]:[]),
    ...my.fieldCards.filter(x=>x.canAttack).map(c=>({name:c.number,power:c.powerCurrent}))];
  const active=my.costActive;
  const plan=attackPlan(units.map(x=>x.power),opponent.leaderPower,active);
  const available=my.handCardCanPlay?.filter(Boolean).length;
  const deploy=available ? "另有 "+available+" 张可打出的手牌，注意留咚。":"";
  if (!plan.hits) return "常规面板下暂无能打平领航的攻击。"+deploy;
  const assigned=units.flatMap((u,i)=>plan.counts[i]?[u.name+" +"+plan.counts[i]+" 咚"]:[]);
  return (assigned.length?assigned.join("，")+"。":"无需附加咚。")+"若全部攻向领航，"+plan.hits+
    " 击可命中，全部挡住所需千位反击共 "+plan.pressure+"。"+deploy;
}
