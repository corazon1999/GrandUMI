"use client";

import { useState, type ReactNode } from "react";
import { HOME_MARKET_LIMIT, HOME_WIN_MIN_GAMES, summarizeHomeMarket } from "@/lib/homeMarket";
import type { LeaderLeaderboardItem } from "@/types/net";
import HomeCardImage, { type HomeCardPreview } from "./HomeCardImage";
import styles from "./Campaign.module.css";
import chart from "./HomeMarketCharts.module.css";

const LEADER_COLORS = ["#226c60", "#684695", "#356fb2", "#b65436", "#aa7b18",
  "#a74978", "#73883b", "#448f9d", "#795744", "#515981"];
const count = (value: number) => value.toLocaleString("zh-CN");
const percent = (value: number) => (100 * value).toFixed(1) + "%";

interface Slice {
  id: string;
  label: string;
  color: string;
  games: number;
  rate: number;
  wins?: number;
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

function Donut({ label, slices, selectedId, children }: {
  label: string; slices: Slice[]; selectedId?: string; children: ReactNode;
}) {
  const [activeId, setActiveId] = useState<string | null>(null);
  // 胜率各有分母，只在计算圆弧角度时按总和换算；文字始终显示领航自己的原始比率。
  const total = slices.reduce((sum, slice) => sum + slice.rate, 0);
  const active = slices.find(slice => slice.id === activeId);
  let sum = 0;
  return (
    <div className={chart.donut} onKeyDown={event => { if (event.key === "Escape") setActiveId(null); }}>
      <svg viewBox="0 0 200 200" role="group" aria-label={label}>
        {total === 0 && <circle cx="100" cy="100" r="77" fill="none" stroke="var(--rule)" strokeWidth="36" />}
        {slices.filter(slice => slice.rate > 0).map(slice => {
          const start = sum / total;
          sum += slice.rate;
          return (
            <path key={slice.id} d={arcPath(start, sum / total)} fill="none" stroke={slice.color} strokeWidth="36"
              role="img" tabIndex={0} data-selected={slice.id === selectedId}
              aria-label={`${slice.label}，${count(slice.games)} 场，${percent(slice.rate)}`}
              onPointerEnter={() => setActiveId(slice.id)} onPointerLeave={() => setActiveId(null)}
              onFocus={() => setActiveId(slice.id)} onBlur={() => setActiveId(null)} />
          );
        })}
      </svg>
      <div className={chart.center}>{active ? <><strong>{percent(active.rate)}</strong><span>{active.label}</span></> : children}</div>
      {active && (
        <div role="tooltip" className={chart.preview}>
          {active.card && <HomeCardImage key={active.card.number} card={active.card} sizes="128px" eager className={chart.previewImage} />}
          <strong>{active.label}</strong>
          {active.card && <small>{active.card.number}</small>}
          <span>{count(active.games)} 场 · {percent(active.rate)}</span>
          {active.wins !== undefined && <span>胜场 {count(active.wins)} · 负场 {count(active.games - active.wins)}</span>}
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
  const usageSlices: Slice[] = topUsage.map((item, index) => ({
    id: item.leaderNumber, label: leaders[item.leaderNumber]?.name ?? item.leaderNumber,
    color: LEADER_COLORS[index], games: item.games, rate: item.games / appearances, card: leaders[item.leaderNumber],
  }));
  if (otherGames) usageSlices.push({ id: "others", label: "其他", color: "#85808d", games: otherGames, rate: otherGames / appearances });
  // 同时入围两榜的领航共用颜色，其余胜率榜领航依次使用该图的空余颜色。
  const winIds = new Set(topWin.map(item => item.leaderNumber));
  const sharedColors = new Map(usageSlices.filter(slice => winIds.has(slice.id)).map(slice => [slice.id, slice.color]));
  const occupied = new Set(sharedColors.values());
  const available = LEADER_COLORS.filter(color => !occupied.has(color));
  let nextColor = 0;
  const winSlices: Slice[] = topWin.map(item => ({
    id: item.leaderNumber, label: leaders[item.leaderNumber]?.name ?? item.leaderNumber,
    color: sharedColors.get(item.leaderNumber) ?? available[nextColor++], games: item.games,
    rate: item.winRate, wins: item.wins, card: leaders[item.leaderNumber],
  }));
  const selected = winSlices.find(slice => slice.id === selectedId);

  return (
    <div className={chart.panels}>
      <section className={styles.inset + " " + chart.panel} aria-label="领航使用率">
        <h3>领航使用率</h3>
        <p className={chart.caption}>{`按出场次数排名 · 前 ${HOME_MARKET_LIMIT} 名及其他`}</p>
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
                  <strong>{percent(slice.rate)}</strong>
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
        <p className={chart.caption}>{`近 7 天出场至少 ${HOME_WIN_MIN_GAMES} 次 · 胜率前 ${HOME_MARKET_LIMIT} 名`}</p>
        {winSlices.length > 0 ? (
          <div className={chart.body}>
            <div className={chart.result}>
              <Donut label="领航胜率" slices={winSlices} selectedId={selected?.id}>
                <strong>{selected ? percent(selected.rate) : winSlices.length}</strong><span>{selected?.label ?? "入榜领航"}</span>
              </Donut>
              <p className={chart.note}>扇区按各领航胜率的相对大小绘制</p>
              {selected && selected.wins !== undefined && <div className={chart.record}>
                <span>胜场 {count(selected.wins)}</span><span>负场 {count(selected.games - selected.wins)}</span>
              </div>}
            </div>
            <ol className={chart.list}>
              {winSlices.map((slice, index) => (
                <li key={slice.id}>
                  <button type="button" className={chart.row} aria-pressed={slice === selected}
                    onClick={() => setSelectedId(slice === selected ? null : slice.id)}>
                    <Dot color={slice.color} />
                    <span className={chart.rank}>{index + 1}</span>
                    {slice.card && <HomeCardImage card={slice.card} className={chart.thumb} />}
                    <span className={chart.identity}><b>{slice.label}</b><small>{count(slice.games)} 场</small></span>
                    <strong>{percent(slice.rate)}</strong>
                  </button>
                </li>
              ))}
            </ol>
          </div>
        ) : <p className={chart.empty}>当前周期暂无领航达到样本门槛。</p>}
      </section>
    </div>
  );
}
