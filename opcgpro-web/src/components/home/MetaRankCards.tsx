"use client";

import { useState } from "react";
import { useCardArtVersion } from "@/hooks/useCardArtVersion";
import { getCard } from "@/data/CardLoader";
import { advanceImageFallback, thumbSrc } from "@/lib/sprite";
import { EMPTY, PANEL } from "@/components/ui/SiteChrome";
import { nameOf, type LeaderRow } from "@/lib/metaStats";
import type { HomeCardPreview } from "./HomeCardImage";
import LeaderUsagePieChart, { type LeaderPieItem } from "./LeaderUsagePieChart";

const USAGE_LIST_LIMIT = 10;
const WIN_LIST_LIMIT = 10;

function toPreviewCard(code: string): HomeCardPreview | undefined {
  const card = getCard(code);
  const sprite = card?.sprites?.at(-1) || card?.sprite;
  if (!card || !sprite) return undefined;
  return {
    number: card.number,
    name: card.name,
    color: card.color ?? "",
    rarity: card.rarity ?? "",
    image: sprite,
    fallbackImage: card.image,
    pending: false,
  };
}

function LeaderThumb({ code, highlight, isOther }: { code?: string; highlight: boolean; isOther?: boolean }) {
  useCardArtVersion();
  if (isOther) {
    return (
      <span className="size-8 shrink-0 overflow-hidden rounded-[4px] border border-outline bg-surface-subtle">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/home-preview/pandaman-other.jpg" alt="" className="size-full object-cover object-top" />
      </span>
    );
  }
  const card = code ? getCard(code) : undefined;
  const sprite = card?.sprites?.at(-1) || card?.sprite;
  if (!sprite) {
    return (
      <span className="grid size-8 shrink-0 place-items-center rounded-[4px] border border-dashed border-outline-strong bg-surface font-mono text-mono-sm text-on-surface-muted">
        {EMPTY}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={thumbSrc(sprite)}
      alt=""
      loading="lazy"
      draggable={false}
      onError={(event) => advanceImageFallback(event.currentTarget, [sprite, card?.image])}
      className={
        "size-8 shrink-0 rounded-[4px] border object-cover " +
        (highlight ? "border-primary" : "border-outline")
      }
    />
  );
}

function RankRow({
  rank,
  label,
  code,
  isOther,
  ratio,
  note,
  highlight,
  active,
  onHover,
  onClick,
}: {
  rank: string;
  label: string;
  code?: string;
  isOther?: boolean;
  ratio: string;
  note?: string;
  highlight: boolean;
  active: boolean;
  onHover: (hovering: boolean) => void;
  onClick?: () => void;
}) {
  const content = (
    <>
      <span
        className={
          "flex justify-center font-display text-label-lg tabular-nums " +
          (highlight ? "font-bold text-primary" : "text-on-surface-muted")
        }
      >
        {rank}
      </span>
      <span className="flex min-w-0 items-center gap-2.5">
        <LeaderThumb code={code} highlight={highlight} isOther={isOther} />
        <span className={"truncate text-label-lg text-on-surface " + (highlight ? "font-semibold" : "")}>{label}</span>
      </span>
      <span
        className={
          "shrink-0 whitespace-nowrap text-right font-mono text-sm tabular-nums sm:text-mono-md " +
          (highlight ? "font-bold text-primary" : "text-on-surface")
        }
      >
        {ratio}
        {note && <span className="block font-body font-normal text-on-surface-muted sm:inline"><span className="hidden sm:inline"> · </span>{note}</span>}
      </span>
    </>
  );

  const rowClass =
    "grid flex-1 min-h-11 grid-cols-[1.75rem_minmax(0,1fr)_auto] items-center gap-x-3 py-2 text-left transition-colors duration-state-change " +
    (active ? "bg-surface-background/80 ring-1 ring-inset ring-primary/40 " : "");

  if (onClick && !isOther) {
    return (
      <button
        type="button"
        onClick={onClick}
        onPointerEnter={() => onHover(true)}
        onPointerLeave={() => onHover(false)}
        onBlur={() => onHover(false)}
        className={rowClass + "hover:bg-surface-background/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"}
      >
        {content}
      </button>
    );
  }

  return (
    <div
      onPointerEnter={() => onHover(true)}
      onPointerLeave={() => onHover(false)}
      className={rowClass}
    >
      {content}
    </div>
  );
}

function ratioText(value: number | null | undefined): string {
  return value == null ? EMPTY : `${(value * 100).toFixed(1)}%`;
}

export function UsageRankCard({
  rows,
  totalGames,
  onOpenMatrix,
  onSelectLeader,
}: {
  rows: LeaderRow[];
  totalGames?: number;
  onOpenMatrix?: () => void;
  onSelectLeader?: (code: string) => void;
}) {
  useCardArtVersion();
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const top = rows.slice(0, USAGE_LIST_LIMIT);
  const rest = rows.slice(USAGE_LIST_LIMIT);
  const restUsage = rest.reduce((sum, row) => sum + (row.usage ?? 0), 0);
  const restGames = rest.reduce((sum, row) => sum + row.games, 0);

  const pieItems: LeaderPieItem[] = [
    ...top.map((row) => ({
      key: row.code,
      label: nameOf(row.code),
      value: row.games,
      displayValue: ratioText(row.usage),
      card: toPreviewCard(row.code),
    })),
    ...(rest.length > 0
      ? [{ key: "__other__", label: "其他", value: restGames, displayValue: ratioText(restUsage), isOther: true }]
      : []),
  ];

  return (
    <article
      aria-label="领袖使用率"
      className={PANEL + " flex min-w-0 flex-col gap-3 p-4 shadow-sm sm:gap-5 sm:p-6"}
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-outline pb-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-display text-headline-md text-on-surface">领袖使用率</h2>
          <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
            {(totalGames ?? 0).toLocaleString()} 有效对局
          </span>
        </div>
        <span className="text-label-sm text-on-surface-muted">按占比排序</span>
      </header>

      {top.length === 0 ? (
        <p className="py-6 text-center text-body-sm text-on-surface-muted">暂无数据 {EMPTY}</p>
      ) : (
        <div className="grid grid-cols-1 items-stretch gap-3 sm:gap-6 lg:grid-cols-12">
          <div className="order-last flex items-center justify-center px-1 sm:order-none lg:col-span-7 xl:col-span-8">
            <div className="w-full max-w-[740px]">
              <LeaderUsagePieChart
                items={pieItems}
                ariaLabel="领袖使用率占比饼状图"
                activeLeader={activeKey}
                onHoverLeader={(leader) => setActiveKey(leader)}
                onSelectLeader={(code) => onSelectLeader?.(code)}
              />
            </div>
          </div>
          <div className="flex h-full min-w-0 flex-col divide-y divide-outline lg:col-span-5 xl:col-span-4">
            {top.map((row, index) => (
              <RankRow
                key={row.code}
                rank={String(index + 1)}
                label={nameOf(row.code)}
                code={row.code}
                ratio={ratioText(row.usage)}
                note={`${row.games.toLocaleString()} 场`}
                highlight={index === 0}
                active={activeKey === row.code}
                onHover={(h) => setActiveKey(h ? row.code : null)}
                onClick={onSelectLeader ? () => onSelectLeader(row.code) : undefined}
              />
            ))}
            {rest.length > 0 && (
              <RankRow
                rank={EMPTY}
                label="其他"
                isOther
                ratio={ratioText(restUsage)}
                note={`${restGames.toLocaleString()} 场`}
                highlight={false}
                active={activeKey === "__other__"}
                onHover={(h) => setActiveKey(h ? "__other__" : null)}
              />
            )}
          </div>
        </div>
      )}

      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-outline pt-3 text-body-sm text-on-surface-muted">
        <span>使用率按所选环境、模式与赛制统计</span>
        {onOpenMatrix && (
          <button
            type="button"
            onClick={onOpenMatrix}
            className="inline-flex min-h-11 items-center px-1 text-label-sm text-primary hover:underline pointer-fine:min-h-0 pointer-fine:px-0"
          >
            查看对阵一图流 →
          </button>
        )}
      </div>
    </article>
  );
}

export function WinRateRankCard({
  rows,
  totalGames,
  onOpenMatrix,
  onSelectLeader,
}: {
  rows: LeaderRow[];
  totalGames?: number;
  onOpenMatrix?: () => void;
  onSelectLeader?: (code: string) => void;
}) {
  useCardArtVersion();
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const ranked = rows
    .filter((row) => row.rate != null)
    .slice()
    .sort((a, b) => (b.rate ?? 0) - (a.rate ?? 0))
    .slice(0, WIN_LIST_LIMIT);

  const pieItems: LeaderPieItem[] = ranked.map((row) => ({
    key: row.code,
    label: nameOf(row.code),
    value: row.rate ?? 0,
    displayValue: ratioText(row.rate),
    card: toPreviewCard(row.code),
  }));

  return (
    <article
      aria-label="领袖胜率"
      className={PANEL + " flex min-w-0 flex-col gap-3 p-4 shadow-sm sm:gap-5 sm:p-6"}
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-outline pb-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-display text-headline-md text-on-surface">领袖胜率</h2>
          <span className="font-mono text-mono-sm text-on-surface-muted">前 {Math.max(1, ranked.length)} 名</span>
        </div>
        <span className="font-mono text-mono-sm text-on-surface-muted">扇区按胜率权重分布</span>
      </header>

      {ranked.length === 0 ? (
        <p className="py-6 text-center text-body-sm text-on-surface-muted">暂无数据 {EMPTY}</p>
      ) : (
        <div className="grid grid-cols-1 items-stretch gap-3 sm:gap-6 lg:grid-cols-12">
          <div className="order-last flex items-center justify-center px-1 sm:order-none lg:col-span-7 xl:col-span-8">
            <div className="w-full max-w-[740px]">
              <LeaderUsagePieChart
                items={pieItems}
                ariaLabel="领袖胜率占比饼状图"
                activeLeader={activeKey}
                onHoverLeader={(leader) => setActiveKey(leader)}
                onSelectLeader={(code) => onSelectLeader?.(code)}
              />
            </div>
          </div>
          <div className="flex h-full min-w-0 flex-col divide-y divide-outline lg:col-span-5 xl:col-span-4">
            {ranked.map((row, index) => (
              <RankRow
                key={row.code}
                rank={String(index + 1)}
                label={nameOf(row.code)}
                code={row.code}
                ratio={ratioText(row.rate)}
                note={`${row.games.toLocaleString()} 场`}
                highlight={index === 0}
                active={activeKey === row.code}
                onHover={(h) => setActiveKey(h ? row.code : null)}
                onClick={onSelectLeader ? () => onSelectLeader(row.code) : undefined}
              />
            ))}
          </div>
        </div>
      )}

      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-outline pt-3 text-body-sm text-on-surface-muted">
        <span>样本 {(totalGames ?? 0).toLocaleString()} 场</span>
        {onOpenMatrix && (
          <button
            type="button"
            onClick={onOpenMatrix}
            className="inline-flex min-h-11 items-center px-1 text-label-sm text-primary hover:underline pointer-fine:min-h-0 pointer-fine:px-0"
          >
            查看对阵一图流 →
          </button>
        )}
      </div>
    </article>
  );
}
