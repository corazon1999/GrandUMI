"use client";

import { useCardArtVersion } from "@/hooks/useCardArtVersion";
import { useId, useState } from "react";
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
  const id = useId().replace(/:/g, "");
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const points = rows.filter((r) => r[metric] != null);
  if (!points.length) return <p className="text-body-sm text-on-surface-muted">暂无趋势样本 {EMPTY}</p>;

  const values = points.map((r) => r[metric]!);
  const rawMax = Math.max(...values);
  const max = metric === "rate" ? 1 : Math.max(rawMax * 1.12, 1);
  const avg = values.reduce((s, v) => s + v, 0) / values.length;
  const peak = rawMax;
  const latest = values.at(-1)!;
  const format = (n: number) => (metric === "games" ? Math.round(n).toLocaleString("zh-CN") : pct(n));

  const W = 960;
  const H = 180;
  const PAD_L = 48;
  const PAD_R = 16;
  const PAD_T = 16;
  const PAD_B = 26;
  const plotW = W - PAD_L - PAD_R;
  const plotH = H - PAD_T - PAD_B;
  const baseY = PAD_T + plotH;

  const coords = points.map((r, i) => {
    const t = points.length === 1 ? 0.5 : i / (points.length - 1);
    const x = PAD_L + t * plotW;
    const y = baseY - (r[metric]! / max) * plotH;
    return { x, y, date: r.date, value: r[metric]! };
  });

  const linePoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const areaPath =
    coords.length > 1
      ? `M ${coords[0].x.toFixed(1)} ${baseY} L ${coords.map((c) => `${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(" L ")} L ${coords.at(-1)!.x.toFixed(1)} ${baseY} Z`
      : "";
  const activePoint = hoverIdx != null ? coords[hoverIdx] : null;
  const midIdx = Math.floor((coords.length - 1) / 2);

  return (
    <figure className="m-0 flex flex-col gap-3">
      <figcaption className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-3">
          <span className="font-display text-headline-md text-on-surface">{title}</span>
          <small className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
            {points[0].date} — {points.at(-1)!.date}
          </small>
        </div>
        <div className="flex flex-wrap items-center gap-3 font-mono text-mono-sm tabular-nums">
          {activePoint ? (
            <span className="rounded-[6px] border border-primary/40 bg-primary/10 px-2.5 py-0.5 font-semibold text-primary">
              {activePoint.date} · {format(activePoint.value)}
            </span>
          ) : (
            <>
              <span className="text-on-surface-muted">
                最近一天 <strong className="font-semibold text-on-surface">{format(latest)}</strong>
              </span>
              <span className="text-on-surface-muted">
                日均 <strong className="font-semibold text-on-surface">{format(avg)}</strong>
              </span>
              <span className="text-on-surface-muted">
                峰值 <strong className="font-semibold text-primary">{format(peak)}</strong>
              </span>
            </>
          )}
        </div>
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-labelledby={id}
        className="block h-44 w-full select-none"
        onPointerLeave={() => setHoverIdx(null)}
      >
        <defs>
          <linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-primary)" stopOpacity="0.24" />
            <stop offset="100%" stopColor="var(--color-primary)" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <title id={id}>
          {title}，最近一天 {format(latest)}
        </title>

        {[0, 0.5, 1].map((tick) => {
          const y = baseY - tick * plotH;
          const label = format(max * tick);
          return (
            <g key={tick}>
              <line
                x1={PAD_L}
                y1={y}
                x2={W - PAD_R}
                y2={y}
                stroke="var(--color-outline)"
                strokeWidth="1"
                strokeDasharray={tick === 0 ? undefined : "4 4"}
              />
              <text
                x={PAD_L - 8}
                y={y}
                textAnchor="end"
                dominantBaseline="central"
                fontSize="11"
                fill="var(--color-on-surface-muted)"
              >
                {label}
              </text>
            </g>
          );
        })}

        {areaPath && <path d={areaPath} fill={`url(#${id}-fill)`} />}
        {coords.length > 1 && (
          <polyline
            points={linePoints}
            stroke="var(--color-primary)"
            strokeWidth="2.5"
            strokeLinejoin="round"
            strokeLinecap="round"
            fill="none"
          />
        )}

        {activePoint && (
          <line
            x1={activePoint.x}
            y1={PAD_T}
            x2={activePoint.x}
            y2={baseY}
            stroke="var(--color-primary)"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
        )}

        {coords.map((c, idx) => {
          const isHot = hoverIdx === idx || (hoverIdx == null && idx === coords.length - 1);
          const colW = coords.length > 1 ? plotW / (coords.length - 1) : plotW;
          return (
            <g key={c.date}>
              <circle
                cx={c.x}
                cy={c.y}
                r={isHot ? 4.5 : 2.5}
                fill={isHot ? "var(--color-primary)" : "var(--color-surface)"}
                stroke="var(--color-primary)"
                strokeWidth="2"
              />
              <rect
                x={c.x - colW / 2}
                y={PAD_T}
                width={colW}
                height={plotH}
                fill="transparent"
                style={{ cursor: "crosshair" }}
                onPointerEnter={() => setHoverIdx(idx)}
              />
            </g>
          );
        })}

        {[0, ...(coords.length > 2 ? [midIdx] : []), ...(coords.length > 1 ? [coords.length - 1] : [])].map((idx) => {
          const c = coords[idx];
          const anchor = idx === 0 ? "start" : idx === coords.length - 1 ? "end" : "middle";
          return (
            <text
              key={idx}
              x={c.x}
              y={H - 6}
              textAnchor={anchor}
              fontSize="11"
              fill="var(--color-on-surface-muted)"
            >
              {c.date.slice(5)}
            </text>
          );
        })}
      </svg>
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
