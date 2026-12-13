"use client";

import { useState } from "react";
import { regionName, sortedRegions, useProfileQuery } from "@/net/profileInsights";
import type { RatingDay, RankInsights } from "@/net/profileInsights";
import type { RankedMode } from "@/types/net";

const selectClass = "min-h-9 max-w-full rounded-lg border border-outline-strong bg-surface px-2 text-xs font-bold text-on-surface";
const score = (n: number) => n.toFixed(1);

function RatingPlot({ days }: { days: RatingDay[] }) {
  const [selected, setSelected] = useState("");
  const active = days.find(day => day.day === selected) ?? days[days.length - 1];
  const low = Math.floor(Math.min(...days.flatMap(d => [d.before, d.after])));
  const high = Math.max(low + 1, Math.ceil(Math.max(...days.flatMap(d => [d.before, d.after]))));
  const first = Date.parse(days[0].day);
  const span = Date.parse(days[days.length - 1].day) - first;
  const x = (day: RatingDay) => span ? 3 + (Date.parse(day.day) - first) * 94 / span : 50;
  const y = (rating: number) => 93 - (rating - low) * 86 / (high - low);
  const delta = active.after - active.before;
  return (
    <>
      <div className="mt-4 flex gap-2 text-xs tabular-nums text-on-surface-muted">
        <div className="flex flex-col justify-between py-1 text-right"><span>{high}</span><span>{low}</span></div>
        <div className="relative h-32 flex-1 border-y border-outline bg-surface-subtle">
          <svg className="absolute inset-0 h-full w-full text-primary" viewBox="0 0 100 100" preserveAspectRatio="none"
            role="img" aria-label="按实际日期连接每日最后一局的匹配分">
            <line x1="0" x2="100" y1="50" y2="50" stroke="currentColor" strokeOpacity=".15" vectorEffect="non-scaling-stroke" />
            <polyline points={days.map(d => `${x(d)},${y(d.after)}`).join(" ")} fill="none" stroke="currentColor" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
          </svg>
          {days.map(day => (
            <button type="button" key={day.day} aria-pressed={day === active}
              title={`${day.day} · ${day.games} 场 · ${score(day.before)} → ${score(day.after)}`}
              onClick={() => setSelected(day.day)}
              className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-primary bg-surface hover:bg-primary aria-pressed:bg-primary aria-pressed:ring-4 aria-pressed:ring-primary/25"
              style={{ left: x(day) + "%", top: y(day.after) + "%" }} />
          ))}
        </div>
      </div>
      <div className="mt-1 flex justify-between pl-10 text-xs tabular-nums text-on-surface-muted">
        <span>{days[0].day.slice(5)}</span>{span > 0 && <span>{days[days.length - 1].day.slice(5)}</span>}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-sm tabular-nums">
        <select aria-label="查看每日结算" className={selectClass} value={active.day} onChange={e => setSelected(e.target.value)}>
          {days.map(day => <option key={day.day} value={day.day}>{day.day} · {day.games} 场</option>)}
        </select>
        <span>{score(active.before)} → <b>{score(active.after)}</b></span>
        <strong className={delta < 0 ? "text-error" : "text-success"}>{delta > 0 ? "+" : ""}{score(delta)}</strong>
      </div>
    </>
  );
}

export function DailyRatingChart() {
  const [mode, setMode] = useState<RankedMode>("standard");
  const { data, error, retry } = useProfileQuery("ratings", { mode });
  return (
    <section className="mt-4 border-t border-outline pt-4 text-on-surface">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold">每日匹配分变化</h3>
        <select aria-label="匹配分模式" className={selectClass} value={mode} onChange={e => setMode(e.target.value as RankedMode)}>
          <option value="standard">标准排位</option><option value="wild">超限排位</option>
        </select>
      </div>
      <p className="mt-1 text-xs leading-5 text-on-surface-muted">本赛季近 30 天，按北京时间显示有结算的日期。曲线采用实际匹配分（MMR），点击日期查看当日涨跌。</p>
      {error ? <button type="button" className="mt-3 text-sm text-error" onClick={retry}>{error} 重试</button>
        : data?.days.length ? <RatingPlot days={data.days} />
        : <p role="status" className="mt-3 text-sm text-on-surface-muted">{data ? "这段时间还没有排位结算。" : "正在读取匹配分…"}</p>}
    </section>
  );
}

export function RankFilters({ region, onRegion, data, error, retry }: {
  region: string; onRegion: (value: string) => void; data?: RankInsights; error?: string; retry: () => void;
}) {
  const population = data?.population ?? [];
  const total = population.reduce((sum, item) => sum + item.count, 0);
  const codes = sortedRegions(Array.from(new Set([...(data?.regions ?? []), ...(region ? [region] : [])])));
  return (
    <section className="mb-3 space-y-2 text-sm text-on-surface">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 font-bold">国家或地区
          <select className={selectClass} value={region} onChange={e => onRegion(e.target.value)}>
            <option value="">全部地区</option>
            {codes.map(code => <option key={code} value={code}>{regionName(code)}</option>)}
          </select>
        </label>
        <span className="text-xs text-on-surface-muted">{region
          ? "名次按所选地区重排，段位和阵营总分仍按全服计算。"
          : "仅列出有上榜玩家自愿公开的地区，可在个人中心填写。"}</span>
      </div>
      {error ? <button type="button" className="text-error" onClick={retry}>{error} 重试</button>
        : !data ? <p role="status">正在读取地区与段位分布…</p>
        : <details className="rounded-lg border border-outline bg-surface px-3">
          <summary className="cursor-pointer py-2 font-bold">全服段位人数分布 · 上榜 {total} 人</summary>
          <div className="grid gap-x-6 gap-y-2 pb-3 @[720px]:grid-cols-2">
            {population.map(item => (
              <div key={item.tier} className="flex items-center gap-2 text-xs tabular-nums">
                <span className="w-20">{item.tier}</span>
                <div className="h-2 flex-1 rounded bg-surface-subtle"><div className="h-full rounded bg-primary" style={{ width: item.count / total * 100 + "%" }} /></div>
                <strong className="w-14 text-right">{item.count} 人</strong>
                <span className="w-14 text-right text-on-surface-muted">{(item.count / total * 100).toFixed(1)}%</span>
              </div>
            ))}
          </div>
        </details>}
    </section>
  );
}
