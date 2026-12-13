"use client";

import { useEffect, useState } from "react";
import {
  CARD_RELEASES, rankedPool, revealPercent, unlockCountdown, unlockTime,
  type RankedQueue, type ReleaseRecord,
} from "@/data/cardReleases";
import { useNetStore } from "@/store/netStore";

const queues = [["ranked", "标准"], ["rankedWild", "超限"]] as const;

function UnlockClock({ time }: { time: number }) {
  const [now, setNow] = useState<number>();
  useEffect(() => {
    const tick = () => {
      const current = Date.now();
      setNow(current);
      if (current >= time) window.clearInterval(timer);
    };
    const timer = window.setInterval(tick, 1000);
    tick();
    return () => window.clearInterval(timer);
  }, [time]);
  return (
    <span className="font-semibold text-primary tabular-nums">
      {now == null ? "正在核对时间" : unlockCountdown(time, now)}
    </span>
  );
}

function schedule(release: ReleaseRecord | undefined, mode: RankedQueue) {
  const entry = release?.unlock?.[mode];
  const time = unlockTime(entry?.at);
  return entry?.source.trim() && time != null ? { ...entry, time } : null;
}

/** 数量沿用当前批次的完整卡集，不能用首页截取的前几张预览图推算。 */
export default function NewCardPreview({ set, count }: { set: string; count?: number }) {
  const environment = useNetStore(state => state.connState === "connected" ? state.matchEnvironment : null);
  const release = CARD_RELEASES[set];
  const percent = revealPercent(count, release?.total);
  const sale = release?.sale?.source.trim() && unlockTime(release.sale.date + "T00:00:00Z") != null ? release.sale : null;
  const hasSchedule = queues.some(([mode]) => schedule(release, mode));
  return (
    <article data-release-preview={set} className="min-w-0 rounded-lg border border-outline bg-surface px-4 py-3 text-body-sm text-on-surface">
      <div className="grid gap-x-6 gap-y-2 @[720px]:grid-cols-2 @[1100px]:grid-cols-3">
        <div className="space-y-1.5">
          <h3 className="flex flex-wrap items-center gap-2 font-bold">
            <span className="rounded bg-on-surface px-2 py-1 text-label-sm text-surface">新卡预告</span>
            {set} {release?.title}
          </h3>
          <p className="tabular-nums">
            {count == null ? "收录数待确认" : <>已揭晓并收录 <strong>{count}</strong> 张</>}
            {percent != null ? ` / ${release?.total} 张 · ${percent}%`
              : count == null && release?.total ? ` · 共 ${release.total} 张` : " · 总数待确认"}
          </p>
          {percent != null && <progress aria-label={set + " 收录进度"} value={count} max={release?.total}
            className="block h-1.5 w-full max-w-72 accent-primary"/>}
        </div>
        <div className="space-y-1.5">
          <p>发售日　{sale ? <time dateTime={sale.date}>{sale.region} {sale.date}</time> : "待确认"}</p>
          <p>收录记录　{release ? <time dateTime={release.record.date}>{release.record.date}</time> : "待确认"}</p>
          <details className="text-label-sm text-on-surface-muted">
            <summary className="cursor-pointer font-semibold text-primary">查看依据</summary>
            <p className="mt-1">当前图鉴按卡号去重，异画不重复计数。收录进度可能晚于官方揭晓。</p>
            {release && <p>更新日志 v{release.record.version} · {release.record.summary}</p>}
            {release?.history && <p>{release.history}</p>}
            {sale && <p>发售依据 · {sale.source}</p>}
            {queues.map(([mode, label]) => {
              const entry = schedule(release, mode);
              return entry && <p key={mode}>{label}排位 · {entry.at} · {entry.source}</p>;
            })}
            <p>{environment ? `大厅匹配环境第 ${environment.revision} 版。` : "尚未收到当前匹配环境。"}单卡仍受禁限和组卡规则约束。</p>
          </details>
        </div>
        <div className="space-y-1 @[720px]:col-span-2 @[1100px]:col-span-1">
          <h4 className="font-semibold">排位解禁{!hasSchedule && " · 无已确认的后续排期"}</h4>
          {queues.map(([mode, label]) => {
            const entry = schedule(release, mode);
            return (
              <p key={mode} className="flex flex-wrap gap-x-2 text-label-sm text-on-surface-muted">
                <span>{label} · {rankedPool(set, environment?.queues[mode])}</span>
                {entry ? <UnlockClock time={entry.time}/> : hasSchedule && <span>解禁时间待确认</span>}
              </p>
            );
          })}
        </div>
      </div>
    </article>
  );
}
