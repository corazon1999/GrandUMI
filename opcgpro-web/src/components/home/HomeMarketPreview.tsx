"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  calculateCardHoverPlacement,
  DESKTOP_CARD_HOVER_PREVIEW_HEIGHT_APPROX,
  DESKTOP_CARD_HOVER_PREVIEW_WIDTH,
  shouldShowDesktopCardHoverPreview,
} from "@/lib/cardHoverPlacement";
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
const ROW = "grid min-h-11 grid-cols-[1.75rem_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 py-3 min-[760px]:grid-cols-12 min-[760px]:gap-3";
const TRACK = "col-span-1 col-start-2 h-1.5 overflow-hidden rounded-full bg-surface-subtle min-[760px]:col-span-4 min-[760px]:col-start-auto";
const LEADER_THUMB = "size-8 shrink-0 overflow-hidden rounded-[4px] border";
const count = (value: number) => value.toLocaleString("zh-CN");
const percent = (value: number) => (100 * value).toFixed(1) + "%";
/** 进度条视觉缩放：参考稿把最高占比放大到约 49%，其余按比例。 */
const barWidth = (rate: number, max: number) => Math.max(2, (rate / max) * 49).toFixed(1) + "%";

function LeaderThumb({ card, highlight }: { card?: HomeCardPreview; highlight: boolean }) {
  if (!card) {
    return <span data-leader-thumb className={LEADER_THUMB + " flex items-center justify-center border-outline bg-surface-subtle font-mono text-mono-sm text-on-surface-muted"}>…</span>;
  }
  return (
    <span data-leader-thumb className={LEADER_THUMB + (highlight ? " border-primary" : " border-outline")}>
      <HomeCardImage card={card} sizes="32px" className="size-full object-cover" />
    </span>
  );
}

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

  const showHoverPreview = (card: HomeCardPreview | undefined, targetEl: HTMLElement) => {
    if (!card) return;
    const thumb = targetEl.querySelector<HTMLElement>("[data-leader-thumb]") ?? targetEl;
    setHoverPreview({ card, rect: thumb.getBoundingClientRect() });
  };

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
  const usageMax = summary.topUsage[0]?.games ?? 0;
  const winMax = summary.topWin[0]?.winRate ?? 0;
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
                <span className="text-label-md text-on-surface-muted">按占比排序</span>
              </header>
              <div className="flex flex-col divide-y divide-outline">
                {summary.topUsage.map((item, index) => {
                  const card = leaders[item.leaderNumber];
                  const rate = item.games / summary.appearances;
                  return (
                    <button key={item.leaderNumber} type="button" onClick={() => onNavigate({ view: "stats", leader: item.leaderNumber })}
                      onPointerEnter={(e) => { if (shouldShowDesktopCardHoverPreview(e.pointerType)) showHoverPreview(card, e.currentTarget); }}
                      onPointerLeave={() => setHoverPreview(null)}
                      onBlur={() => setHoverPreview(null)}
                      className={ROW + " text-left transition-colors duration-state-change hover:bg-surface-background/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"}>
                      <span className="col-span-1 flex justify-center font-display text-headline-md tabular-nums" style={{ color: index === 0 ? undefined : "var(--color-on-surface-muted)" }}>
                        <span className={index === 0 ? "font-bold text-primary" : ""}>{index + 1}</span>
                      </span>
                      <span className="col-span-1 flex min-w-0 items-center gap-2.5 min-[760px]:col-span-4">
                        <LeaderThumb card={card} highlight={index === 0} />
                        <span className={"truncate text-label-lg text-on-surface " + (index === 0 ? "font-semibold" : "")}>{card?.name ?? item.leaderNumber}</span>
                      </span>
                      <span className={TRACK}>
                        <span className={"block h-full rounded-full " + (index === 0 ? "bg-primary" : "bg-on-surface-muted/45")} style={{ width: barWidth(rate, 1) }} />
                      </span>
                      <span className="col-span-1 flex min-w-0 flex-col items-end min-[760px]:col-span-3">
                        <span className={"font-mono text-mono-md tabular-nums " + (index === 0 ? "font-bold text-primary" : "text-on-surface")}>
                          {percent(rate)} · {count(item.games)} 场
                        </span>
                        <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">胜率 {percent(item.winRate)}</span>
                      </span>
                    </button>
                  );
                })}
                {summary.otherGames > 0 && (
                  <div className={ROW}>
                    <span className="col-span-1 flex justify-center font-mono text-mono-sm text-on-surface-muted">—</span>
                    <span className="col-span-1 flex min-w-0 items-center gap-2.5 min-[760px]:col-span-4">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-[4px] border border-outline bg-surface-subtle font-mono text-mono-sm text-on-surface-muted">…</span>
                      <span className="text-label-lg text-on-surface">其他</span>
                    </span>
                    <span className={TRACK}>
                      <span className="block h-full rounded-full bg-on-surface-muted/45" style={{ width: barWidth(summary.otherGames / summary.appearances, 1) }} />
                    </span>
                    <span className="col-span-1 min-w-0 text-right font-mono text-mono-md text-on-surface tabular-nums min-[760px]:col-span-3">
                      {percent(summary.otherGames / summary.appearances)} · {count(summary.otherGames)} 场
                    </span>
                  </div>
                )}
              </div>
            </article>

            {/* 领航胜率 */}
            <article className={CARD + " lg:col-span-6"} aria-label="领航胜率">
              <header className={CARD_HEAD}>
                <div className="flex min-w-0 flex-wrap items-center gap-3">
                  <h3 className={CARD_TITLE}>领航胜率</h3>
                  <span className="font-mono text-mono-md text-on-surface-muted">前 {Math.min(HOME_MARKET_LIMIT, summary.topWin.length || HOME_MARKET_LIMIT)} 名</span>
                </div>
                <span className="font-mono text-mono-md text-on-surface-muted">虚线：50% 基准线</span>
              </header>
              {summary.topWin.length > 0 ? (
                <div className="flex flex-col divide-y divide-outline">
                  {summary.topWin.map((item, index) => {
                    const card = leaders[item.leaderNumber];
                    return (
                      <button key={item.leaderNumber} type="button" onClick={() => onNavigate({ view: "stats", leader: item.leaderNumber })}
                        onPointerEnter={(e) => { if (shouldShowDesktopCardHoverPreview(e.pointerType)) showHoverPreview(card, e.currentTarget); }}
                        onPointerLeave={() => setHoverPreview(null)}
                        onBlur={() => setHoverPreview(null)}
                        className={ROW + " text-left transition-colors duration-state-change hover:bg-surface-background/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"}>
                        <span className="col-span-1 flex justify-center font-display text-headline-md tabular-nums">
                          <span className={index === 0 ? "font-bold text-primary" : "text-on-surface-muted"}>{index + 1}</span>
                        </span>
                        <span className="col-span-1 flex min-w-0 items-center gap-2.5 min-[760px]:col-span-4">
                          <LeaderThumb card={card} highlight={index === 0} />
                          <span className={"truncate text-label-lg text-on-surface " + (index === 0 ? "font-semibold" : "")}>{card?.name ?? item.leaderNumber}</span>
                        </span>
                        <span className={TRACK + " relative"}>
                          <span className={"block h-full rounded-full " + (index === 0 ? "bg-primary" : "bg-on-surface-muted/45")}
                            style={{ width: barWidth(item.winRate, Math.max(winMax, 0.01)) }} />
                          <span aria-hidden="true" className="absolute inset-y-0 left-1/2 border-l border-dashed border-on-surface/50" />
                        </span>
                        <span className={"col-span-1 min-w-0 whitespace-nowrap text-right font-mono text-mono-md tabular-nums min-[760px]:col-span-3 " + (index === 0 ? "font-bold text-primary" : "text-on-surface")}>
                          {percent(item.winRate)} · {count(item.games)} 场
                        </span>
                      </button>
                    );
                  })}
                </div>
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
