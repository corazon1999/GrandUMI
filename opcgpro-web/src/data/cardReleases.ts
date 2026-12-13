import type { MatchEnvironment } from "@/types/net";

export type RankedQueue = "ranked" | "rankedWild";
export interface ReleaseRecord {
  title: string;
  total?: number;
  record: { date: string; version: string; summary: string };
  history?: string;
  sale?: { date: string; region: string; source: string };
  unlock?: Partial<Record<RankedQueue, { at: string; source: string }>>;
}

// 按已发布的更新日志核对。未确认的发售日、总数或排位时刻留空，不外推最大卡号。
const starter = {
  total: 17,
  record: { date: "2026-12-05", version: "2026.12.05.1", summary: "ST37、ST38 两套预组各补齐 17 张。" },
  history: "2026.10.11.1 记录两套预组的领袖开放排位，未给出整套预组的解禁时刻。",
};

export const CARD_RELEASES: Readonly<Record<string, ReleaseRecord | undefined>> = {
  EB06: {
    title: "东海篇",
    record: { date: "2026-12-06", version: "2026.12.06.1", summary: "东海篇新增 11 张，图鉴当时共收录 15 张。" },
  },
  ST37: { ...starter, title: "路飞预组" },
  ST38: { ...starter, title: "克洛克达尔预组" },
  OP18: {
    title: "主卡集",
    total: 119,
    record: { date: "2026-10-31", version: "2026.10.31.1", summary: "补齐 OP18-118，全弹共 119 个卡号。" },
    history: "2026.10.11.1 记录标准排位解除 OP18 的系列限制。2026.11.25.1 记录标准排位合并卡池。",
  },
};

export function revealPercent(count: number | undefined, total: number | undefined) {
  if (count == null || !total || total <= 0 || count < 0 || count > total) return null;
  return Math.floor(count * 100 / total);
}

export function rankedPool(set: string, environment?: MatchEnvironment) {
  if (!environment) return "卡池未知";
  if (environment.allowedSets.length && !environment.allowedSets.includes(set)) return "卡集未开放";
  const bans = environment.bannedCards.filter(number => number.startsWith(set + "-")).length;
  return bans ? `卡集开放，另禁 ${bans} 张` : "按当前规则开放";
}

// 排位排期必须包含时区，不能把当地发售日或日志日期当作解禁时刻。
export function unlockTime(at?: string) {
  if (!at || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})$/.test(at)) return null;
  // Date.parse 会把 2 月 30 日等错误日期滚动到次月，必须先校验原始日历时间。
  const local = at.slice(0, 19);
  const checked = Date.parse(local + "Z");
  if (!Number.isFinite(checked) || new Date(checked).toISOString().slice(0, 19) !== local) return null;
  const time = Date.parse(at);
  return Number.isFinite(time) ? time : null;
}

export function unlockCountdown(time: number, now: number) {
  if (time <= now) return "已到预定时间，以当前卡池为准";
  const remaining = Math.ceil((time - now) / 1000);
  const days = Math.floor(remaining / 86400);
  const clock = [Math.floor(remaining / 3600) % 24, Math.floor(remaining / 60) % 60, remaining % 60]
    .map(n => String(n).padStart(2, "0")).join(":");
  return `距预定解禁 ${days ? days + " 天 " : ""}${clock}`;
}
