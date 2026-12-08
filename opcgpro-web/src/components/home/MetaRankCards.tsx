"use client";

import { useCardArtVersion } from "@/hooks/useCardArtVersion";
import { getCard } from "@/data/CardLoader";
import { advanceImageFallback, thumbSrc } from "@/lib/sprite";
import { EMPTY, PANEL } from "@/components/ui/SiteChrome";
import { nameOf, type LeaderRow } from "@/lib/metaStats";

/**
 * 环境概览双栏排行卡，严格对齐 Stitch 参考稿「领袖使用率 / 领袖胜率」：
 * 每行 12 栏网格 = 1 栏名次 + 4 栏卡图与名称 + 4 栏比例条 + 3 栏数值。
 * 使用率按「占比 / 30%」映射条宽，胜率按百分比直接映射并在 50% 处画虚线基线。
 */
const USAGE_SCALE = 0.3;

function LeaderThumb({ code, highlight }: { code: string; highlight: boolean }) {
  useCardArtVersion();
  const card = getCard(code);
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
  ratio,
  width,
  note,
  baseline,
  highlight,
}: {
  rank: string;
  label: string;
  code?: string;
  ratio: string;
  width: number;
  note?: string;
  baseline?: boolean;
  highlight: boolean;
}) {
  return (
    <div className="grid grid-cols-12 items-center gap-x-2 gap-y-1 border-t border-outline py-3 first:border-t-0 first:pt-0 last:pb-0 sm:gap-3">
      <div className="col-span-1 flex justify-center">
        <span
          className={
            "font-display text-headline-md tabular-nums " +
            (highlight ? "font-bold text-primary" : "text-on-surface-muted")
          }
        >
          {rank}
        </span>
      </div>
      <div className="col-span-7 flex min-w-0 items-center gap-2.5 sm:col-span-4">
        {code ? (
          <>
            <LeaderThumb code={code} highlight={highlight} />
            <span
              className={
                "truncate text-label-sm " +
                (highlight ? "font-semibold text-on-surface" : "text-on-surface")
              }
            >
              {label}
            </span>
          </>
        ) : (
          <>
            <span className="grid size-8 shrink-0 place-items-center rounded-[4px] border border-outline bg-surface-subtle font-mono text-mono-sm text-on-surface-muted">
              …
            </span>
            <span className="text-label-sm text-on-surface">{label}</span>
          </>
        )}
      </div>
      <span
        className={
          "col-span-4 whitespace-nowrap text-right font-mono text-mono-sm tabular-nums sm:hidden " +
          (highlight ? "font-bold text-primary" : "text-on-surface")
        }
      >
        {ratio}
      </span>
      <div
        className={
          "col-span-12 h-1.5 overflow-hidden rounded-full bg-surface-subtle sm:col-span-4 " +
          (baseline ? "relative" : "")
        }
      >
        <div
          className={
            "h-full rounded-full " + (highlight ? "bg-primary" : "bg-on-surface-muted/45")
          }
          style={{ width: `${width}%` }}
        />
        {baseline && (
          <span
            aria-hidden="true"
            className="absolute inset-y-0 left-1/2 border-l border-dashed border-on-surface/50"
          />
        )}
      </div>
      <span
        className={
          "hidden whitespace-nowrap text-right font-mono text-mono-sm tabular-nums sm:col-span-3 sm:block " +
          (highlight ? "font-bold text-primary" : "text-on-surface")
        }
      >
        {ratio}
        {note ? ` · ${note}` : ""}
      </span>
      {note ? (
        <span className="col-span-12 text-right font-mono text-mono-sm text-on-surface-muted tabular-nums sm:hidden">
          {note}
        </span>
      ) : null}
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
}: {
  rows: LeaderRow[];
  totalGames?: number;
  onOpenMatrix?: () => void;
}) {
  // 原型展示前 6 名并把剩余份额聚合为「其他」，这里保持同一结构。
  const top = rows.slice(0, 6);
  const rest = rows.slice(6);
  const restUsage = rest.reduce((sum, row) => sum + (row.usage ?? 0), 0);
  const restGames = rest.reduce((sum, row) => sum + row.games, 0);
  return (
    <article
      aria-label="领袖使用率"
      className={PANEL + " flex min-w-0 flex-col gap-5 p-6 shadow-sm"}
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

      <div className="flex flex-col">
        {top.length === 0 && (
          <p className="py-6 text-center text-body-sm text-on-surface-muted">暂无数据 {EMPTY}</p>
        )}
        {top.map((row, index) => (
          <RankRow
            key={row.code}
            rank={String(index + 1)}
            label={nameOf(row.code)}
            code={row.code}
            ratio={ratioText(row.usage)}
            width={Math.max(2, Math.min(100, ((row.usage ?? 0) / USAGE_SCALE) * 100))}
            note={`${row.games.toLocaleString()} 场`}
            highlight={index === 0}
          />
        ))}
        {rest.length > 0 && (
          <RankRow
            rank={EMPTY}
            label="其他"
            ratio={ratioText(restUsage)}
            width={Math.max(2, Math.min(100, (restUsage / USAGE_SCALE) * 100))}
            note={`${restGames.toLocaleString()} 场`}
            highlight={false}
          />
        )}
      </div>

      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-outline pt-3 text-body-sm text-on-surface-muted">
        <span>使用率按所选环境、模式与赛制统计</span>
        {onOpenMatrix && (
          <button
            type="button"
            onClick={onOpenMatrix}
            className="text-label-sm text-primary hover:underline"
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
}: {
  rows: LeaderRow[];
  totalGames?: number;
  onOpenMatrix?: () => void;
}) {
  const ranked = rows
    .filter((row) => row.rate != null)
    .slice()
    .sort((a, b) => (b.rate ?? 0) - (a.rate ?? 0))
    .slice(0, 5);
  return (
    <article
      aria-label="领袖胜率"
      className={PANEL + " flex min-w-0 flex-col gap-5 p-6 shadow-sm"}
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-outline pb-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-display text-headline-md text-on-surface">领袖胜率</h2>
          <span className="font-mono text-mono-sm text-on-surface-muted">前 5 名</span>
        </div>
        <span className="font-mono text-mono-sm text-on-surface-muted">
          虚线：50% 基准线
        </span>
      </header>

      <div className="flex flex-col">
        {ranked.length === 0 && (
          <p className="py-6 text-center text-body-sm text-on-surface-muted">暂无数据 {EMPTY}</p>
        )}
        {ranked.map((row, index) => (
          <RankRow
            key={row.code}
            rank={String(index + 1)}
            label={nameOf(row.code)}
            code={row.code}
            ratio={ratioText(row.rate)}
            width={Math.max(2, Math.min(100, (row.rate ?? 0) * 100))}
            note={`${row.games.toLocaleString()} 场`}
            baseline
            highlight={index === 0}
          />
        ))}
      </div>

      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-outline pt-3 text-body-sm text-on-surface-muted">
        <span>
          50% 基准线为胜负分界参考
          {totalGames != null ? ` · 样本 ${totalGames.toLocaleString()} 场` : ""}
        </span>
        {onOpenMatrix && (
          <button
            type="button"
            onClick={onOpenMatrix}
            className="text-label-sm text-primary hover:underline"
          >
            查看对阵一图流 →
          </button>
        )}
      </div>
    </article>
  );
}
