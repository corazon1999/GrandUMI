"use client";

import { useState } from "react";
import { LayoutGrid } from "lucide-react";
import { useCardArtVersion } from "@/hooks/useCardArtVersion";
import { SelectField } from "@/components/ui/FormControls";
import {
  downloadLeaderMatchupMatrixImage,
  generateLeaderMatchupMatrixImage,
} from "@/lib/leaderMatchupMatrixExport";
import { nameOf, pct, useReport, type Board, type LeaderRow, type Pair, type Report } from "@/lib/metaStats";
import type { LeaderLeaderboardItem, LeaderboardPeriod } from "@/types/net";
import { CardLabel } from "./MetaStatsParts";
import styles from "./MetaStats.module.css";
import { BTN_SECONDARY, EMPTY, PANEL } from "@/components/ui/SiteChrome";

/**
 * 对阵一图流，对齐 Stitch 参考稿：
 * 1) 顶部筛选与图例条（搜索 / 加入指定 Leader / 导出 / 四档配色图例）；
 * 2) 矩阵上方说明条（图标 + 标题 + 说明 + 样本不足胶囊）；
 * 3) 带边框的矩阵表，优势绿 / 均势黄 / 劣势红 / 样本不足灰。
 */
const LEGEND = [
  { label: "优势", className: "bg-success" },
  { label: "均势", className: "bg-tcg-yellow" },
  { label: "劣势", className: "bg-tcg-red" },
  { label: "样本不足", className: "bg-surface-subtle border border-outline" },
];

export default function MetaMatchups({
  board,
  query,
  expired,
  label,
  period,
  pinned,
  onPin,
  onPair,
}: {
  board: Report<Board>;
  query: string;
  expired: () => void;
  label: string;
  period: LeaderboardPeriod;
  pinned: string;
  onPin: (code: string) => void;
  onPair: (a: string, b: string) => void;
}) {
  useCardArtVersion();
  const all = board.data!.items;
  const leaders = all.slice(0, 20);
  const extra = all.find((l) => l.code === pinned);
  if (extra && !leaders.some((l) => l.code === extra.code)) leaders.splice(19, 1, extra);
  const ids = leaders.map((l) => l.code);
  const { report, error } = useReport<Record<string, Pair[]>>(
    query + "&section=matrix&ids=" + encodeURIComponent(ids.join(",")),
    expired,
  );
  const [exporting, setExporting] = useState(false);
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const rows = report?.data;
  async function download() {
    if (!rows) return;
    setExporting(true);
    setMessage("");
    try {
      const ordered: LeaderLeaderboardItem[] = leaders.map((l: LeaderRow, i) => ({
        rank: i + 1,
        leaderNumber: l.code,
        games: l.games,
        wins: l.wins,
        losses: l.games - l.wins,
        usageRate: l.usage,
        winRate: l.rate,
        firstGames: l.firstGames,
        firstWinRate: l.firstRate,
        secondGames: l.secondGames,
        secondWinRate: l.secondRate,
        insufficientSample: l.games < 20,
      }));
      const matrixRows = ids.map((code) => ({
        leaderNumber: code,
        items: rows![code].map((p) => ({
          rank: ids.indexOf(p.code) + 1,
          leaderNumber: p.code,
          games: p.games,
          wins: p.wins,
          losses: p.wins == null ? null : p.games - p.wins,
          winRate: p.rate,
          firstGames: p.firstGames,
          firstWins: p.firstWins,
          firstLosses: p.firstGames - p.firstWins,
          firstWinRate: p.firstRate,
          secondGames: p.secondGames,
          secondWins: p.secondWins,
          secondLosses: p.secondGames - p.secondWins,
          secondWinRate: p.secondRate,
          isMirror: p.mirror,
        })),
      }));
      const img = await generateLeaderMatchupMatrixImage({
        period,
        filterTier: "all",
        leaderboardItems: ordered,
        orderedLeaders: ordered,
        matrix: {
          proto: "MsgLeaderMatchupMatrix",
          period,
          filterTier: "all",
          result: true,
          rows: matrixRows,
        },
        totalMatches: board.data!.total,
        minimumGames: 0,
        generatedAt: new Date(board.version),
        scopeLabel: label,
        lowSampleGames: 20,
      });
      downloadLeaderMatchupMatrixImage(img);
    } catch {
      setMessage("导出失败，请重试。");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {/* 筛选与图例条 */}
      <section className={"flex flex-wrap items-end justify-between gap-4 px-5 py-4 " + PANEL + " shadow-sm"}>
        <div className="grid w-full grid-cols-1 items-end gap-x-4 gap-y-3 sm:grid-cols-2 lg:w-auto lg:flex lg:flex-wrap">
          <label className="flex min-w-0 flex-col gap-1">
            <span className="whitespace-nowrap text-label-sm text-on-surface-muted">查找 Leader</span>
            <input
              aria-label="查找矩阵 Leader"
              placeholder="输入领航名称或卡号"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="min-h-11 w-full min-w-0 rounded-none border-0 border-b border-outline bg-transparent px-0 py-2 text-body-md text-on-surface outline-none transition-[border-color] placeholder:text-on-surface-muted hover:border-outline-strong focus:border-primary focus:ring-0 lg:w-56"
            />
          </label>
          <label className="flex min-w-0 flex-col gap-1">
            <span className="whitespace-nowrap text-label-sm text-on-surface-muted">加入指定 Leader</span>
            <SelectField
              aria-label="加入指定 Leader"
              value={extra?.code ?? ""}
              onChange={(e) => onPin(e.target.value)}
              className="min-h-10 w-full px-0 py-1.5 text-body-sm lg:w-56"
              wrapperClassName="w-full lg:w-56"
            >
              <option value="">使用率前 20</option>
              {all
                .filter(
                  (l) =>
                    l.code === pinned ||
                    (l.code + " " + nameOf(l.code)).toLowerCase().includes(search.trim().toLowerCase()),
                )
                .map((l) => (
                  <option key={l.code} value={l.code}>
                    {nameOf(l.code)} · {l.code}
                  </option>
                ))}
            </SelectField>
          </label>
          <button
            type="button"
            disabled={!rows || !ids.length || exporting}
            onClick={download}
            className={BTN_SECONDARY + " w-full px-3 sm:w-auto sm:self-end"}
          >
            {exporting ? "正在导出…" : "导出一图流"}
          </button>
          {message && <span role="status" className="text-label-sm text-error sm:self-end">{message}</span>}
        </div>
        <div className="flex flex-wrap items-center gap-4 text-label-sm text-on-surface-muted">
          {LEGEND.map((item) => (
            <span key={item.label} className="inline-flex items-center gap-1.5">
              <span className={"inline-block size-3 rounded-[4px] " + item.className} />
              {item.label}
            </span>
          ))}
        </div>
      </section>

      <section className={PANEL + " flex flex-col gap-5 p-5 shadow-sm"}>
        {/* 说明条 */}
        <div className="flex flex-col items-start justify-between gap-3 rounded-[12px] border border-dashed border-outline bg-surface-background p-5 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <LayoutGrid size={22} aria-hidden="true" className="shrink-0 text-on-surface-muted" />
            <div className="flex flex-col">
              <h2 className="font-display text-title-md text-on-surface">榜前 {leaders.length} 对阵矩阵</h2>
              <p className="text-body-sm text-on-surface-muted">
                横轴为对手，纵轴为我方；胜率按纵轴我方视角统计，少于 20 场标记样本不足。
              </p>
            </div>
          </div>
          <span className="shrink-0 rounded-[4px] border border-outline bg-surface px-2.5 py-0.5 font-mono text-mono-sm text-on-surface-muted">
            {report ? `${leaders.length} × ${leaders.length}` : EMPTY}
          </span>
        </div>

        {error ? (
          <p role="status" className="rounded-[8px] border border-error/40 bg-error/5 px-4 py-3 text-body-sm text-error">{error}</p>
        ) : !rows ? (
          <p className="py-10 text-center text-body-sm text-on-surface-muted">正在加载对阵一图流… {EMPTY}</p>
        ) : (
          <div className={styles.matrix} data-testid="leader-matchup-matrix-scroll">
            <table className="w-full border-collapse text-center font-mono text-mono-sm">
              <thead>
                <tr className="bg-surface-background">
                  <th className="border border-outline p-3 text-left text-label-sm text-on-surface">我方 ↓ / 对手 →</th>
                  {leaders.map((l) => (
                    <th key={l.code} className="min-w-24 border border-outline p-2 align-bottom">
                      <div className="mx-auto">
                        <CardLabel code={l.code} image={false} />
                        <span className="mt-1 block text-label-sm font-bold text-primary tabular-nums">{pct(l.rate)}</span>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {leaders.map((l, rowIndex) => {
                  const opponents = new Map(rows[l.code]?.map((p) => [p.code, p]));
                  return (
                    <tr key={l.code}>
                      <th className="min-w-36 border border-outline bg-surface-background p-2 text-left">
                        <div className="flex items-center gap-2">
                          <span className="w-4 shrink-0 text-center text-label-sm font-bold text-primary tabular-nums">{rowIndex + 1}</span>
                          <CardLabel code={l.code} />
                        </div>
                      </th>
                      {ids.map((id) => {
                        const p = opponents.get(id);
                        const shade =
                          !p || p.games < 20
                            ? "low"
                            : p.mirror
                              ? "mirror"
                              : p.rate! > 0.52
                                ? "up"
                                : p.rate! < 0.48
                                  ? "down"
                                  : "even";
                        return (
                          <td
                            key={id}
                            data-shade={shade}
                            className="border border-outline p-2 align-middle"
                          >
                            <button
                              type="button"
                              aria-label={nameOf(l.code) + " 对 " + nameOf(id)}
                              onClick={() => onPair(l.code, id)}
                              className="w-full rounded-[4px] px-1 py-1 transition-colors hover:bg-on-surface/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                            >
                              <span className="block text-body-sm font-bold tabular-nums text-on-surface">
                                {l.code === id ? "镜像" : pct(p?.rate)}
                              </span>
                              <span className="block font-mono text-mono-sm text-on-surface-muted tabular-nums">
                                {p?.games ?? 0} 场
                              </span>
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
