"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { calculateCardHoverPlacement } from "@/lib/cardHoverPlacement";
import HomeMarketPie, { type MarketSlice } from "./HomeMarketPie";
import { HomeRequest } from "@/net/HomeProtocol";
import { useNetStore } from "@/store/netStore";
import type { MsgLeaderLeaderboard } from "@/types/net";
import { HOME_MARKET_LIMIT, HOME_WIN_MIN_GAMES, summarizeHomeMarket } from "@/lib/homeMarket";
import type { HomeCardPreview } from "./HomeCardImage";
import HomeCardImage from "./HomeCardImage";
import type { HomeLocation } from "./homeLocation";

const CACHE_MS = 2 * 60_000;
let lastGood: { savedAt: number; data: MsgLeaderLeaderboard } | null = null;

const SECONDARY_BUTTON =
  "inline-flex min-h-11 items-center gap-1.5 rounded bg-surface px-4 py-1.5 text-label-md text-on-surface " +
  "border border-outline shadow-sm transition-colors duration-state-change hover:bg-surface-subtle " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";
const CARD = "flex min-w-0 flex-col gap-5 rounded-[12px] border border-outline bg-surface p-4 shadow-sm @[720px]:p-6";
const CARD_HEAD = "flex flex-wrap items-center justify-between gap-2 border-b border-outline pb-3";
const CARD_TITLE = "font-display text-headline-md text-on-surface";
const count = (value: number) => value.toLocaleString("zh-CN");
function LeaderHoverPopover({ card, rect }: { card: HomeCardPreview; rect: DOMRect }) {
  if (typeof document === "undefined") return null;
  const previewWidth = 260;
  const previewHeight = 406;
  const placement = calculateCardHoverPlacement({
    rect,
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
    previewWidth,
    previewHeight,
    rotateQuarterTurn: false,
    gap: 12,
  });
  return createPortal(
    <div
      data-home-leader-hover-preview
      role="tooltip"
      className="pointer-events-none fixed z-50 flex flex-col gap-2 rounded-[12px] border border-outline-strong bg-surface p-2 shadow-2xl"
      style={{ left: placement.left, top: placement.top, width: previewWidth }}
    >
      <div className="relative aspect-[5/7] w-full overflow-hidden rounded-[8px] bg-surface-subtle">
        <HomeCardImage card={card} highRes sizes={`${previewWidth}px`} className="size-full object-cover" />
      </div>
      <div className="flex items-center justify-between gap-2 px-1 pb-0.5">
        <span className="min-w-0 truncate text-label-md font-semibold text-on-surface">{card.name}</span>
        <span className="shrink-0 font-mono text-mono-sm text-on-surface-muted">{card.number}</span>
      </div>
    </div>,
    document.body,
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
  const [hoverPreview, setHoverPreview] = useState<{ card: HomeCardPreview; rect: DOMRect } | null>(null);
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

  const updatedAt = payload?.generatedAtUtc ? new Date(payload.generatedAtUtc) : null;
  const summary = summarizeHomeMarket(payload?.items ?? []);
  const usageSlices: MarketSlice[] = summary.topUsage.map(item => ({
    id: item.leaderNumber, card: leaders[item.leaderNumber], games: item.games,
    rate: item.games / summary.appearances, winRate: item.winRate,
  }));
  if (summary.otherGames) usageSlices.push({
    id: "others", games: summary.otherGames, rate: summary.otherGames / summary.appearances,
  });
  const winSlices = summary.topWin.map(item => ({
    id: item.leaderNumber, card: leaders[item.leaderNumber], games: item.games, rate: item.winRate,
  }));
  const openLeader = (leader: string) => onNavigate({ view: "stats", leader });
  const preview = (card?: HomeCardPreview, rect?: DOMRect) => setHoverPreview(card && rect ? { card, rect } : null);
  const hasData = summary.topUsage.length > 0;

  return (
    <section ref={target} data-home-section="market" aria-labelledby="home-market-title"
      className="border-b border-outline bg-surface-background py-10">
      <div className="stitch-container flex flex-col gap-6 px-page-margin">
        <div className="flex flex-wrap items-end justify-between gap-gutter-md">
          <div className="flex flex-col gap-1">
            <p className="font-mono text-mono-sm uppercase tracking-widest text-on-surface-muted">Meta Snapshot · 近 7 天真人有效对局</p>
            <div className="flex flex-wrap items-baseline gap-3">
              <h2 id="home-market-title" className="font-display text-headline-lg text-on-surface">环境速览</h2>
              <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
                {payload?.totalMatches ? `${count(payload.totalMatches)} 场有效对局` : "—"}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {updatedAt && !Number.isNaN(updatedAt.valueOf()) && (
              <time dateTime={updatedAt.toISOString()} className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
                更新于 {updatedAt.toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false })}
              </time>
            )}
            <button type="button" onClick={() => onNavigate({ view: "stats", matchups: true })} className={SECONDARY_BUTTON}>
              查看对阵一图流 →
            </button>
            <button type="button" onClick={() => onNavigate({ view: "stats" })} className={SECONDARY_BUTTON}>查看完整环境统计 ↗</button>
          </div>
        </div>

        {hasData ? (
          <div className="grid grid-cols-1 items-stretch gap-gutter-lg lg:grid-cols-12">
            {/* 领航使用率 */}
            <article className={CARD + " lg:col-span-6"} aria-label="领航使用率">
              <header className={CARD_HEAD}>
                <div className="flex min-w-0 flex-wrap items-center gap-3">
                  <h3 className={CARD_TITLE}>领航使用率</h3>
                  <span className="font-mono text-mono-md text-on-surface-muted tabular-nums">{count(summary.appearances)} 场</span>
                </div>
              </header>
              <HomeMarketPie slices={usageSlices} onOpen={openLeader} onPreview={preview} />
            </article>

            {/* 领航胜率 */}
            <article className={CARD + " lg:col-span-6"} aria-label="领航胜率">
              <header className={CARD_HEAD}>
                <div className="flex min-w-0 flex-wrap items-center gap-3">
                  <h3 className={CARD_TITLE}>领航胜率</h3>
                  <span className="font-mono text-mono-md text-on-surface-muted">前 {Math.min(HOME_MARKET_LIMIT, summary.topWin.length || HOME_MARKET_LIMIT)} 名</span>
                </div>
                <span className="text-label-md text-on-surface-muted">扇区按各领航胜率的相对大小绘制</span>
              </header>
              {winSlices.length > 0 ? (
                <HomeMarketPie slices={winSlices} onOpen={openLeader} onPreview={preview} />
              ) : (
                <p className="rounded-[8px] border border-dashed border-outline-strong bg-surface-background/40 px-4 py-8 text-center text-body-sm text-on-surface-muted">
                  近 7 天暂无领航达到 {HOME_WIN_MIN_GAMES} 场样本门槛。
                </p>
              )}
            </article>
          </div>
        ) : (
          <div role="status"
            className="flex min-h-24 flex-wrap items-center justify-between gap-3 rounded-[12px] border border-dashed border-outline-strong bg-surface p-6 text-body-sm text-on-surface-muted">
            <span>
              {failed ? "环境数据暂时无法读取。" : near && connection !== "connected" ? "正在连接统计服务…" : "正在读取最近对局…"}
              {failed && <span className="ml-2">显示上一次成功的数据</span>}
            </span>
            {failed && <button type="button" onClick={() => { setFailed(false); setRetry((value) => value + 1); }} className={SECONDARY_BUTTON}>重试</button>}
          </div>
        )}

      </div>
      {hoverPreview && <LeaderHoverPopover card={hoverPreview.card} rect={hoverPreview.rect} />}
    </section>
  );
}
