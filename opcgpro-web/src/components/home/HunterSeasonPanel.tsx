"use client";
import { CircleHelp } from "lucide-react";
import styles from "./Lobby.module.css";
import { useEffect, useState } from "react";
import type { RankProfileSnapshot, RankFaction, RankedMode } from "@/types/net";
import { HomeRequest } from "@/net/HomeProtocol";
import { HUNTER_SEAS, SeaChoiceCard, SeaNameBadge, EquippedSeasonTitleBadge } from "@/components/ui/HunterIdentity";
import HunterDefeatCount from "@/components/ui/HunterDefeatCount";
import { showMessage } from "@/components/ui/MessageBox";

export default function HunterSeasonPanel({ profile, mode }: { profile: RankProfileSnapshot; mode: RankedMode }) {
  const [pendingSea, setPendingSea] = useState<RankFaction | null>(null);
  useEffect(() => setPendingSea(null), [mode, profile.faction]);
  useEffect(() => {
    if (!pendingSea) return;
    const timer = setTimeout(() => setPendingSea(null), 10_000);
    return () => clearTimeout(timer);
  }, [pendingSea]);
  const selectSea = (sea: RankFaction) => {
    if (pendingSea) return;
    if (HomeRequest.selectRankFaction(sea, false, mode)) setPendingSea(sea);
    else showMessage("服务器未连接，请重连后选择出海海域", "error");
  };
  const next = [10,100,1000,10000].find(n => n > profile.rankPoints);
  return <section data-paper-ui data-hunter-season-panel className="rounded-md border border-outline bg-surface p-4 shadow-sm sm:p-5">
    <header className="flex flex-wrap items-center justify-between gap-2 border-b border-outline pb-3"><div>
      <p className="font-mono text-mono-sm uppercase tracking-widest text-on-surface-muted">S2 · 四海启航</p>
      <h3 className="mt-1 text-title-md text-on-surface">赏金猎人排位赛</h3>
    </div><span className="rounded border border-outline bg-surface-background px-3 py-1 font-mono text-mono-sm text-on-surface-muted">11 月 30 日结算</span></header>
    <EquippedSeasonTitleBadge identity={profile}/>
    {!profile.faction ? <><p className="mt-4 text-body-sm text-on-surface-muted">选择你的出海海域。所有猎人的击败数量从 0 开始，航线在本赛季锁定。</p>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">{HUNTER_SEAS.map(sea => <SeaChoiceCard key={sea.id} sea={sea}
        disabled={pendingSea !== null} selected={pendingSea === sea.id} pending={pendingSea === sea.id}
        onSelect={() => selectSea(sea.id)}/>)}</div></>
      : <div className="mt-4 flex flex-wrap items-center gap-4 rounded-md border border-outline bg-surface-background p-3">
        <SeaNameBadge sea={profile.faction as RankFaction}/><div className="min-w-0 flex-1"><p className="text-sm font-bold text-on-surface">{profile.tier}</p>
          <p className="mt-1 font-display text-headline-lg tabular-nums text-primary"><HunterDefeatCount value={profile.rankPoints}/></p>
          <p className="mt-1 text-body-sm text-on-surface-muted">{next ? <>距离下一段位还需 <HunterDefeatCount value={next-profile.rankPoints}/></> : "猎人巅峰 · 继续争夺四海榜首"}</p></div>
        <span className="font-mono text-mono-sm text-on-surface-muted">{profile.wins} 胜 · {profile.losses} 负</span></div>}
    <details className="mt-2 text-body-sm text-on-surface-muted"><summary className={styles.iconButton + " ml-auto"} title="猎人规则与段位"><CircleHelp size={18} aria-hidden="true" /><span className="sr-only">猎人规则与段位</span></summary>
      <ul className="space-y-2 px-4 pb-4 leading-5"><li>获胜后击败数量 +1；第 3 连胜起，本局增加的击败数量为连胜场次减 1。</li><li>终结对手至少 3 连胜，击败数量额外 +2。</li><li>击败结算前累计击败数量最多海域的玩家，额外 +1；非零并列第一均有效。</li><li>失败不减少击败数量并中断连胜，平局不结算且保留连胜。奖励可以叠加。</li><li>击败数量达到 10 / 100 / 1000 / 10000，分别晋升十人斩、百人斩、千人斩、万人斩。</li><li>无启动倍率、无定级门槛；S1 背包余额及已购装饰原样保留。</li></ul>
    </details>
  </section>;
}
