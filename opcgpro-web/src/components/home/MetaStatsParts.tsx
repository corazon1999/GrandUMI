"use client";

import { useCardArtVersion } from "@/hooks/useCardArtVersion";
import { useId } from "react";
import { SelectField } from "@/components/ui/FormControls";
import { getCard } from "@/data/CardLoader";
import { advanceImageFallback, CARD_BACK_SRC, thumbSrc } from "@/lib/sprite";
import { nameOf, pct, type Daily, type Pair } from "@/lib/metaStats";
import { EMPTY } from "@/components/ui/SiteChrome";

/**
 * 统计页通用零件。外观全部走 Tailwind 令牌（参考稿的 label/body/mono 字阶、
 * outline 描边、surface 纸面），不再套用旧的按钮与表格元素样式。
 */

export function CardLabel({ code, image = true }: { code: string; image?: boolean }) {
  useCardArtVersion();
  const card = getCard(code);
  const sprite = card?.sprites?.at(-1) || card?.sprite;
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      {image && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          loading="lazy"
          src={sprite ? thumbSrc(sprite) : CARD_BACK_SRC}
          alt=""
          className="h-[39px] w-[29px] shrink-0 rounded-[3px] border border-outline object-cover"
          onError={(e) => advanceImageFallback(e.currentTarget, [sprite, card?.image])}
        />
      )}
      <span className="min-w-0">
        <span className="block truncate text-label-md text-on-surface">{nameOf(code)}</span>
        {card && <small className="block font-mono text-mono-sm font-normal text-on-surface-muted">{code}</small>}
      </span>
    </span>
  );
}

/** 筛选字段：标签在上、控件在下，同一行多字段时基线一致。 */
export function Select({
  label,
  value,
  options,
  change,
}: {
  label: string;
  value: string;
  options: Record<string, string>;
  change: (v: string) => void;
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="whitespace-nowrap text-label-sm text-on-surface-muted">{label}</span>
      <SelectField
        value={value}
        onChange={(e) => change(e.target.value)}
        aria-label={label}
        className="w-full min-w-[9rem] px-0 py-1.5"
        wrapperClassName="w-full min-w-[9rem]"
      >
        {Object.entries(options).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </SelectField>
    </label>
  );
}

export function Trend({
  rows,
  metric = "games",
  title,
}: {
  rows: Daily[];
  metric?: "games" | "rate" | "usage";
  title: string;
}) {
  const id = useId();
  const points = rows.filter((r) => r[metric] != null);
  if (!points.length) return <p className="text-body-sm text-on-surface-muted">暂无趋势样本 {EMPTY}</p>;
  const max = metric === "rate" ? 1 : Math.max(...points.map((r) => r[metric]!), 0.001);
  const start = Date.parse(points[0].date),
    end = Date.parse(points.at(-1)!.date);
  const path = points
    .map((r) =>
      [((Date.parse(r.date) - start) / Math.max(1, end - start)) * 600, 58 - (54 * r[metric]!) / max].join(
        ",",
      ),
    )
    .join(" ");
  const format = (n: number) => (metric === "games" ? n.toLocaleString() : pct(n));
  return (
    <figure className="m-0">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-display text-title-md text-on-surface">{title}</span>
        <small className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
          {points[0].date} — {points.at(-1)!.date}
        </small>
      </figcaption>
      <svg
        viewBox="0 0 600 62"
        preserveAspectRatio="none"
        role="img"
        aria-labelledby={id}
        className="my-1 block h-12 w-full"
      >
        <title id={id}>
          {title}，最近一天 {format(points.at(-1)![metric]!)}
        </title>
        <path d="M0 58H600 M0 31H600 M0 4H600" fill="none" stroke="var(--color-outline)" strokeWidth=".7" />
        {points.length === 1 && (
          <circle cx="300" cy={58 - (54 * points[0][metric]!) / max} r="3" fill="var(--color-primary)" />
        )}
        <polyline
          points={path}
          stroke="var(--color-primary)"
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
          fill="none"
        />
      </svg>
      <small className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
        最近一天 {format(points.at(-1)![metric]!)}
      </small>
    </figure>
  );
}

export function Kpis({ items }: { items: [string, string | number][] }) {
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {items.map(([label, value]) => (
        <div key={label} className="rounded-[8px] border border-outline bg-surface px-4 py-3">
          <dt className="text-label-sm text-on-surface-muted">{label}</dt>
          <dd className="mt-1 font-display text-headline-md leading-none text-on-surface tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function PairDetail({
  leader,
  opponent,
  pair,
  swap,
  close,
}: {
  leader: string;
  opponent: string;
  pair: Pair | null;
  swap: () => void;
  close: () => void;
}) {
  return (
    <section
      aria-label="对阵详情"
      className="rounded-[12px] border border-primary/30 bg-primary-tint/40 p-4"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-display text-title-md text-on-surface">
          {nameOf(leader)} <small className="font-normal text-on-surface-muted">对</small> {nameOf(opponent)}
        </h3>
        <div className="flex flex-wrap gap-2">
          {leader !== opponent && (
            <button
              type="button"
              onClick={swap}
              className="min-h-9 rounded-[6px] border border-outline bg-surface px-3 text-label-sm text-on-surface transition-colors hover:bg-surface-subtle"
            >
              交换双方
            </button>
          )}
          <button
            type="button"
            onClick={close}
            className="min-h-9 rounded-[6px] border border-outline bg-surface px-3 text-label-sm text-on-surface transition-colors hover:bg-surface-subtle"
          >
            关闭详情
          </button>
        </div>
      </header>
      {pair ? (
        <div className="mt-3 flex flex-col gap-2">
          <Kpis
            items={[
              [pair.mirror ? "镜像场数" : "交手场数", pair.games],
              ...(pair.mirror
                ? []
                : ([
                    ["胜负", pair.wins + " 胜 / " + (pair.games - pair.wins!) + " 负"],
                    ["总胜率", pct(pair.rate)],
                  ] as [string, string][])),
              ["先手胜率", pct(pair.firstRate) + " · " + pair.firstWins + "/" + pair.firstGames],
              ["后手胜率", pct(pair.secondRate) + " · " + pair.secondWins + "/" + pair.secondGames],
            ]}
          />
          {pair.games < 20 && <small className="text-label-sm text-warning">样本不足 20 场</small>}
        </div>
      ) : (
        <p className="mt-3 text-body-sm text-on-surface-muted">所选范围内双方暂无有效交手。</p>
      )}
    </section>
  );
}
