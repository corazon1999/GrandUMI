"use client";

import { Link2 } from "lucide-react";
import { COLOR_STYLES } from "@/lib/colorMap";
import { bucketLabel, type StatKey, type summarize } from "./deckMetrics";
import type { Filters } from "./SearchPanel";
import ui from "./Workbench.module.css";

type Metrics = ReturnType<typeof summarize>;
type Selection = { filters: Filters; onFilter: (key: StatKey, value: string) => void };
const headings = { 颜色: "颜色", 类型: "类型", 反击: "反击值", 特征: "主要特征" };

export function statLabel(key: StatKey, value: string) {
  if (key === "类型" && value === "场地") return "舞台";
  return key === "反击" && value !== "无反击" ? "+" + value : value;
}

export function CostCurve({ stats, selection }: { stats: Metrics; selection?: Selection }) {
  const peak = Math.max(1, ...stats.curve);
  const selected = selection?.filters.费用;
  return <div className={ui.cost}>
    <div className={ui.costTitle}>
      <strong>费用曲线</strong><span>均费 {stats.average}</span>
      {!!selected?.length && <span className={ui.linked}><Link2 size={13}/>已联动卡池 · {selected.join("/")}费</span>}
    </div>
    <div className={ui.curve}>
      {stats.curve.map((count, i) => {
        const label = bucketLabel(i);
        const bar = <>
          <small>{count || ""}</small>
          <i style={{ height: Math.max(count ? 4 : 0, Math.round(count / peak * 42)) }}/>
          <span>{label}</span>
        </>;
        return selection
          ? <button key={label} type="button" aria-pressed={!!selected?.includes(label)} aria-label={`筛选${label}费，${count}张`}
              title={`${label} 费 · ${count} 张，点击切换筛选`} onClick={() => selection.onFilter("费用", label)}>{bar}</button>
          : <div key={label}>{bar}</div>;
      })}
    </div>
  </div>;
}

export default function DeckSummary({ stats, filters, onFilter, details }: Selection & { stats: Metrics; details: () => void }) {
  return <section data-deck-statistics aria-label="构筑统计" className={ui.summary}>
    <CostCurve stats={stats} selection={{filters, onFilter}}/>
    {(Object.keys(headings) as (keyof typeof headings)[]).map(key => {
      const rows = [...stats.groups[key]];
      return <div className={ui.metric} key={key}>
        <button type="button" className={ui.metricTitle} title="查看完整统计" onClick={details}>{headings[key]}</button>
        {!rows.length && <span className={ui.muted}>—</span>}
        {rows.slice(0, 3).map(([value, n]) => {
          const label = statLabel(key, value);
          return <button key={value} type="button" className={ui.metricValue}
            aria-label={`筛选${key}·${label}，${n}张`} aria-pressed={!!filters[key]?.includes(value)}
            title={`${label} · ${n} 张，点击切换筛选`} onClick={() => onFilter(key, value)}>
            {key === "颜色" && <i className={COLOR_STYLES[value]?.bg}/>}
            <span>{label}</span><b>{n}</b>
          </button>;
        })}
      </div>;
    })}
  </section>;
}
