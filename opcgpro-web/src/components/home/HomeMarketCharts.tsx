"use client";

import { useState, type ReactNode } from "react";
import { HOME_WIN_MIN_GAMES, summarizeHomeMarket } from "@/lib/homeMarket";
import type { LeaderLeaderboardItem } from "@/types/net";
import HomeCardImage, { type HomeCardPreview } from "./HomeCardImage";
import styles from "./Campaign.module.css";
import chart from "./HomeMarketCharts.module.css";

const USAGE_COLORS = ["#226c60", "#684695", "#356fb2", "#b65436", "#aa7b18", "#a74978"];
const WIN_COLOR = "#226c60";
const LOSS_COLOR = "#aa7085";
const count = (value: number) => value.toLocaleString("zh-CN");
const percent = (value: number) => (100 * value).toFixed(1) + "%";

interface Slice {
  id: string;
  label: string;
  color: string;
  games: number;
  card?: HomeCardPreview;
}

// 每个扇区用一条独立的圆弧接收鼠标事件。分成两段弧也能绘制占满一圈的单项。
function arcPath(start: number, end: number) {
  const point = (fraction: number) => {
    const angle = fraction * 2 * Math.PI;
    return [100 + 77 * Math.sin(angle), 100 - 77 * Math.cos(angle)].join(" ");
  };
  return `M ${point(start)} A 77 77 0 0 1 ${point((start + end) / 2)} A 77 77 0 0 1 ${point(end)}`;
}

function Donut({ label, slices, children }: { label: string; slices: Slice[]; children: ReactNode }) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const total = slices.reduce((sum, slice) => sum + slice.games, 0);
  const active = slices.find(slice => slice.id === activeId);
  let sum = 0;
  return (
    <div className={chart.donut} onKeyDown={event => { if (event.key === "Escape") setActiveId(null); }}>
      <svg viewBox="0 0 200 200" role="group" aria-label={label}>
        {slices.filter(slice => slice.games > 0).map(slice => {
          const start = sum / total;
          sum += slice.games;
          return (
            <path key={slice.id} d={arcPath(start, sum / total)} fill="none" stroke={slice.color} strokeWidth="36"
              role="img" tabIndex={0} aria-label={`${slice.label}，${count(slice.games)} 场，${percent(slice.games / total)}`}
              onPointerEnter={() => setActiveId(slice.id)} onPointerLeave={() => setActiveId(null)}
              onFocus={() => setActiveId(slice.id)} onBlur={() => setActiveId(null)} />
          );
        })}
      </svg>
      <div className={chart.center}>{children}</div>
      {active && (
        <div role="tooltip" className={chart.preview}>
          {active.card && <HomeCardImage key={active.card.number} card={active.card} sizes="128px" eager className={chart.previewImage} />}
          <strong>{active.label}</strong>
          {active.card && <small>{active.card.number}</small>}
          <span>{count(active.games)} 场 · {percent(active.games / total)}</span>
        </div>
      )}
    </div>
  );
}

function Dot({ color }: { color: string }) {
  return <i aria-hidden="true" className={chart.dot} style={{ backgroundColor: color }} />;
}

export default function HomeMarketCharts({ items, totalMatches, leaders, onOpen }: {
  items: LeaderLeaderboardItem[];
  totalMatches?: number;
  leaders: Record<string, HomeCardPreview>;
  onOpen: (number: string) => void;
}) {
  const { topUsage, topWin, otherGames, otherCount, appearances } = summarizeHomeMarket(items);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = topWin.find(item => item.leaderNumber === selectedId) ?? topWin[0];
  const selectedCard = selected && leaders[selected.leaderNumber];
  const selectedName = selectedCard?.name ?? selected?.leaderNumber;
  const usageSlices: Slice[] = topUsage.map((item, index) => ({
    id: item.leaderNumber, label: leaders[item.leaderNumber]?.name ?? item.leaderNumber,
    color: USAGE_COLORS[index], games: item.games, card: leaders[item.leaderNumber],
  }));
  if (otherGames) usageSlices.push({ id: "others", label: "其他", color: "#85808d", games: otherGames });
  const resultSlices: Slice[] = selected ? [
    { id: "win", label: selectedName + " · 胜场", games: selected.wins, color: WIN_COLOR, card: selectedCard },
    { id: "loss", label: selectedName + " · 负场", games: selected.losses, color: LOSS_COLOR, card: selectedCard },
  ] : [];

  return (
    <div className={chart.panels}>
      <section className={styles.inset + " " + chart.panel} aria-label="领航使用率">
        <h3>领航使用率</h3>
        <p className={chart.caption}>按出场次数排名</p>
        {usageSlices.length ? (
          <div className={chart.body}>
            <Donut label="领航使用率" slices={usageSlices}>
              <strong>{count(totalMatches ?? appearances / 2)}</strong><span>有效对局</span>
            </Donut>
            <ol className={chart.list}>
              {usageSlices.map(slice => {
                const isOther = slice.id === "others";
                const content = <>
                  <Dot color={slice.color} />
                  {slice.card && <HomeCardImage card={slice.card} className={chart.thumb} />}
                  <span className={chart.identity}><b>{slice.label}</b>
                    <small>{count(slice.games)} 场{isOther && ` · ${otherCount} 名领航`}</small>
                  </span>
                  <strong>{percent(slice.games / appearances)}</strong>
                </>;
                return <li key={slice.id}>{isOther
                  ? <div className={chart.row}>{content}</div>
                  : <button type="button" className={chart.row} onClick={() => onOpen(slice.id)}>{content}</button>}
                </li>;
              })}
            </ol>
          </div>
        ) : <p className={chart.empty}>当前周期暂无可展示的使用率。</p>}
      </section>
      <section className={styles.inset + " " + chart.panel} aria-label="领航胜率">
        <h3>领航胜率</h3>
        <p className={chart.caption}>{`近 7 天出场至少 ${HOME_WIN_MIN_GAMES} 次 · 胜率前 5 名`}</p>
        {selected ? (
          <div className={chart.body}>
            <div className={chart.result}>
              <Donut key={selected.leaderNumber} label="胜负分布" slices={resultSlices}>
                <strong>{percent(selected.winRate)}</strong><span>{selectedName}</span>
              </Donut>
              <div className={chart.record}><span><Dot color={WIN_COLOR} />胜场 {count(selected.wins)}</span>
                <span><Dot color={LOSS_COLOR} />负场 {count(selected.losses)}</span></div>
            </div>
            <ol className={chart.list}>
              {topWin.map((item, index) => {
                const card = leaders[item.leaderNumber];
                return (
                  <li key={item.leaderNumber}>
                    <button type="button" className={chart.row} aria-pressed={item === selected}
                      onClick={() => setSelectedId(item.leaderNumber)}>
                      <span className={chart.rank}>{index + 1}</span>
                      {card && <HomeCardImage card={card} className={chart.thumb} />}
                      <span className={chart.identity}><b>{card?.name ?? item.leaderNumber}</b><small>{count(item.games)} 场</small></span>
                      <strong>{percent(item.winRate)}</strong>
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>
        ) : <p className={chart.empty}>当前周期暂无领航达到样本门槛。</p>}
      </section>
    </div>
  );
}
