"use client";

import { useEffect, useRef, useState } from "react";
import { HomeRequest } from "@/net/HomeProtocol";
import { useNetStore } from "@/store/netStore";
import type { LeaderLeaderboardItem, MsgLeaderLeaderboard } from "@/types/net";
import HomeCardImage, { type HomeCardPreview } from "./HomeCardImage";
import type { HomeLocation } from "./homeLocation";
import styles from "./OldPort.module.css";

const ACTION = styles.control + " inline-flex min-h-11 items-center gap-2 px-3 text-sm font-bold";

const CACHE_MS = 2 * 60_000;
let lastGood: { savedAt: number; data: MsgLeaderLeaderboard } | null = null;

function RankedList({ label, items, leaders, byWin = false, onOpen }: {
  label: string;
  items: LeaderLeaderboardItem[];
  leaders: Record<string, HomeCardPreview>;
  byWin?: boolean;
  onOpen: (number: string) => void;
}) {
  return (
    <div className={styles.inset + " p-3 @[640px]:p-4"}>
      <h3 className="mb-2 text-sm font-bold">{label}</h3>
      {items.length ? (
        <ol className="divide-y divide-[var(--port-seam)]">
          {items.map((item) => {
            const card = leaders[item.leaderNumber];
            return (
              <li key={item.leaderNumber}>
                <button type="button" onClick={() => onOpen(item.leaderNumber)} className={styles.focus + " flex min-h-12 w-full min-w-0 items-center gap-2 py-1.5 text-left hover:bg-[#b98b4b16]"}>
                  {card && <HomeCardImage card={card} className="h-9 w-7 shrink-0 rounded object-cover object-top" />}
                  <span className="min-w-0 flex-1">
                    <strong className="block truncate text-sm">{card?.name ?? item.leaderNumber}</strong>
                    <span className={styles.muted + " block text-xs"}>{item.games.toLocaleString("zh-CN")} 场</span>
                  </span>
                  <span className={(byWin ? styles.accent : styles.statAccent) + " text-sm font-bold tabular-nums"}>
                    {((byWin ? item.winRate : item.usageRate) * 100).toFixed(1)}%
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      ) : <p className={styles.muted + " py-3 text-sm"}>{byWin ? "当前周期暂无领航达到样本门槛。" : "当前周期暂无可展示的使用率。"}</p>}
    </div>
  );
}

export default function HomeMarketPreview({ leaders, onNavigate }: {
  leaders: Record<string, HomeCardPreview>;
  onNavigate: (next: HomeLocation) => void;
}) {
  const target = useRef<HTMLElement>(null);
  const [near, setNear] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [payload, setPayload] = useState<MsgLeaderLeaderboard | null>(() => lastGood?.data ?? null);
  const connection = useNetStore((state) => state.connState);

  useEffect(() => {
    const node = target.current;
    if (!node) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setNear(true);
      observer.disconnect();
    }, { rootMargin: "180px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!near || connection !== "connected") return;
    if (lastGood && Date.now() - lastGood.savedAt < CACHE_MS) {
      setPayload(lastGood.data);
      setFailed(false);
      return;
    }
    let cancelled = false;
    void HomeRequest.requestHomeLeaderboard().then((response) => {
      const ok = response && response.result !== false && response.period === "7d" && Array.isArray(response.items);
      if (ok && response) lastGood = { savedAt: Date.now(), data: response };
      if (cancelled) return;
      setFailed(!ok);
      if (ok) setPayload(response);
    });
    return () => { cancelled = true; };
  }, [near, connection, retry]);

  const items = payload?.items ?? [];
  const minimum = payload?.minimumGames ?? 100;
  const usage = [...items].sort((a, b) => b.usageRate - a.usageRate || b.games - a.games).slice(0, 3);
  const win = items.filter((item) => !item.insufficientSample && item.games >= minimum)
    .sort((a, b) => b.winRate - a.winRate || b.games - a.games).slice(0, 3);
  const updatedAt = payload?.generatedAtUtc ? new Date(payload.generatedAtUtc) : null;

  return (
    <section ref={target} data-home-section="market" aria-labelledby="home-market-title" className={styles.panel + " p-4 @[640px]:p-6"}>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div>
          <h2 id="home-market-title" className={styles.heading + " text-2xl @[900px]:text-3xl"}>环境速览</h2>
          <p className={styles.muted + " mt-1 text-sm"}>近 7 天真人有效对局</p>
        </div>
        <button onClick={() => onNavigate({ view: "stats" })} type="button" className={ACTION}>查看完整数据 <span aria-hidden="true">↗</span></button>
      </div>
      {payload ? (
        <>
          <div className={styles.muted + " mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs leading-5"}>
            {typeof payload.totalMatches === "number" && <span><strong className={styles.statAccent + " mr-1 text-lg"}>{payload.totalMatches.toLocaleString("zh-CN")}</strong>场有效对局</span>}
            <span>胜率入榜至少 {minimum} 场</span>
            {updatedAt && !Number.isNaN(updatedAt.valueOf()) && <time dateTime={updatedAt.toISOString()}>更新于 {updatedAt.toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false })}</time>}
            {failed && <span>显示上一次成功的数据</span>}
          </div>
          <div className="grid gap-2 @[640px]:grid-cols-2 @[640px]:gap-4">
            <RankedList label="领航使用率" items={usage} leaders={leaders} onOpen={(leader) => onNavigate({ view: "stats", leader })} />
            <RankedList label="领航胜率" items={win} leaders={leaders} byWin onOpen={(leader) => onNavigate({ view: "stats", leader })} />
          </div>
        </>
      ) : (
        <div role="status" className={styles.inset + " flex min-h-24 flex-wrap items-center justify-between gap-2 p-4 text-sm"}>
          {failed ? "环境数据暂时无法读取。" : near && connection !== "connected" ? "正在连接统计服务…" : "正在读取最近对局…"}
          {failed && <button type="button" onClick={() => { setFailed(false); setRetry((value) => value + 1); }} className={ACTION}>重试</button>}
        </div>
      )}
      <button type="button" onClick={() => onNavigate({ view: "stats", matchups: true })} className={ACTION + " mt-3"}>查看对阵一图流 <span aria-hidden="true">→</span></button>
    </section>
  );
}
