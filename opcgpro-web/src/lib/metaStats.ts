import { useEffect, useState } from "react";
import { getCard } from "@/data/CardLoader";

export const environments: Record<string, string> = { current: "当前环境", all: "跨环境" };
export const periods = { "7d": "近 7 天", "30d": "近 30 天", all: "全部历史" };
export const queues = { all: "全部公开对局", ranked: "排位", casual: "休闲" };
export const formats = { all: "全部赛制", standard: "标准", wild: "超限" };
export const levels = { all: "全体玩家", elite: "开局排位前 20%" };
export const sections = { overview: "概览", pairs: "对阵", decks: "构筑", opening: "起手与出牌" };

export interface LeaderRow {
  code: string;
  games: number;
  wins: number;
  players: number;
  rate: number;
  usage: number;
  firstGames: number;
  secondGames: number;
  firstRate: number | null;
  secondRate: number | null;
  lower: number;
  adjusted: number | null;
  delta: number | null;
  usageDelta: number | null;
  upper?: number;
  averageTurns?: number;
  atLeader?: number | null;
  environmentAtLeader?: number | null;
  distinctBuilds?: number;
  effectiveBuilds?: number | null;
}
export interface Pair {
  code: string;
  games: number;
  wins: number | null;
  rate: number | null;
  firstGames: number;
  secondGames: number;
  firstWins: number;
  secondWins: number;
  firstRate: number | null;
  secondRate: number | null;
  mirror: boolean;
  averageTurns?: number;
}
export interface Daily {
  date: string;
  games: number;
  rate?: number | null;
  usage?: number;
}
export interface Board {
  total: number;
  items: LeaderRow[];
  trend: Daily[];
}
export interface Overview {
  trend: Daily[];
  common: Pair[];
  favored: Pair[];
  unfavored: Pair[];
}
export interface Decks {
  samples: number;
  since: string | null;
  cards: { code: string; games: number; copies: number; copyCounts?: Record<number, number> }[];
  builds: { signature: string; games: number; wins: number; players: number }[];
}
export interface Opening {
  samples: number;
  since: string | null;
  hands: number;
  handSince: string | null;
  redraws: number;
  cards: { code: string; initial: number; kept: number; final: number }[];
  turns: {
    first: boolean;
    turn: number;
    samples: number;
    cards: { code: string; count: number }[];
    combos: { code: string; count: number }[];
  }[];
}
export interface Report<T> {
  version: string;
  since: string | null;
  until: string;
  data: T | null;
  currentEra?: string;
  environments?: Record<string, string>;
}
export type Navigate = (patch: Record<string, string | null>, replace?: boolean) => void;
export const pct = (n: number | null | undefined) => (n == null ? "—" : (n * 100).toFixed(1) + "%");
export const points = (n: number | null) => (n == null ? "—" : (n > 0 ? "+" : "") + (n * 100).toFixed(1));
export const ratio = (count: number, total: number) => (total ? pct(count / total) : "—");
export const nameOf = (code: string) => getCard(code)?.name ?? code;
export const matchesCode = (code: string, query: string) =>
  (code + " " + nameOf(code)).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
export const snapshotTime = (v: string) =>
  new Date(v).toLocaleString("zh-CN", { hour12: false, timeZone: "Asia/Shanghai" });
const cache = new Map<string, Report<unknown>>();
export function useReport<T>(
  query: string | null,
  onExpired: () => void,
): { report?: Report<T>; error?: string } {
  const [state, setState] = useState<{ query: string; report?: Report<T>; error?: string }>();
  const saved = query ? (cache.get(query) as Report<T> | undefined) : undefined;
  useEffect(() => {
    if (!query || cache.has(query)) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const res = await fetch("/api/meta-stats?" + query, { signal: controller.signal, cache: "no-store" });
        if (res.status === 409) {
          onExpired();
          return;
        }
        if (res.status === 503) {
          setState({ query: query!, error: "正在准备统计快照，页面会自动重试…" });
          timer = setTimeout(load, 5000);
          return;
        }
        if (!res.ok) throw Error("统计暂时不可用，请点击刷新。");
        const report = (await res.json()) as Report<T>;
        if (controller.signal.aborted) return;
        if (cache.size >= 180) cache.delete(cache.keys().next().value!);
        const key = new URLSearchParams(query!);
        if (!key.has("version")) key.set("version", report.version);
        cache.set(key.toString(), report);
        setState({ query: query!, report });
      } catch {
        if (!controller.signal.aborted) setState({ query: query!, error: "统计暂时不可用，请点击刷新。" });
      }
    }
    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [query, onExpired]);
  return saved ? { report: saved } : query && state?.query === query ? state : {};
}
