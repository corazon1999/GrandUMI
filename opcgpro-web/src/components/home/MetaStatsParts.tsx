"use client";

import { useCardArtVersion } from "@/hooks/useCardArtVersion";
import { useId } from "react";
import { getCard } from "@/data/CardLoader";
import { advanceImageFallback, CARD_BACK_SRC, thumbSrc } from "@/lib/sprite";
import { nameOf, pct, type Daily, type Pair } from "@/lib/metaStats";
import styles from "./MetaStats.module.css";

export function CardLabel({ code, image = true }: { code: string; image?: boolean }) {
  useCardArtVersion();
  const card = getCard(code);
  const sprite = card?.sprites?.at(-1) || card?.sprite;
  return (
    <span className={styles.cardLabel}>
      {image && (
        <img
          loading="lazy"
          src={sprite ? thumbSrc(sprite) : CARD_BACK_SRC}
          alt=""
          onError={(e) => advanceImageFallback(e.currentTarget, [sprite, card?.image])}
        />
      )}
      <span>
        {nameOf(code)}
        {card && <small>{code}</small>}
      </span>
    </span>
  );
}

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
    <label className={styles.field}>
      {label}
      <select value={value} onChange={(e) => change(e.target.value)}>
        {Object.entries(options).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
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
  if (!points.length) return <p>暂无趋势样本</p>;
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
    <figure className={styles.trend}>
      <figcaption>
        {title}
        <small>
          {points[0].date} — {points.at(-1)!.date}
        </small>
      </figcaption>
      <svg viewBox="0 0 600 62" preserveAspectRatio="none" role="img" aria-labelledby={id}>
        <title id={id}>
          {title}，最近一天 {format(points.at(-1)![metric]!)}
        </title>
        <path d="M0 58H600 M0 31H600 M0 4H600" fill="none" stroke="#ccc5d2" strokeWidth=".7" />
        {points.length === 1 && <circle cx="300" cy={58 - (54 * points[0][metric]!) / max} r="3" fill="#206e51" />}
        <polyline
          points={path}
          stroke="#206e51"
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
          fill="none"
        />
      </svg>
      <small>最近一天 {format(points.at(-1)![metric]!)}</small>
    </figure>
  );
}
export function Kpis({ items }: { items: [string, string | number][] }) {
  return (
    <dl className={styles.kpis}>
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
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
    <section className={styles.detail} aria-label="对阵详情">
      <header>
        <h3>
          {nameOf(leader)} <small>对</small> {nameOf(opponent)}
        </h3>
        <div>
          {leader !== opponent && <button onClick={swap}>交换双方</button>}{" "}
          <button onClick={close}>关闭详情</button>
        </div>
      </header>
      {pair ? (
        <>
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
          {pair.games < 20 && <small>样本不足 20 场</small>}
        </>
      ) : (
        <p>所选范围内双方暂无有效交手。</p>
      )}
    </section>
  );
}
