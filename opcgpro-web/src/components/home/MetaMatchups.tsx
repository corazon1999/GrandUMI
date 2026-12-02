"use client";

import { useState } from "react";
import {
  downloadLeaderMatchupMatrixImage,
  generateLeaderMatchupMatrixImage,
} from "@/lib/leaderMatchupMatrixExport";
import { nameOf, pct, useReport, type Board, type LeaderRow, type Pair, type Report } from "@/lib/metaStats";
import type { LeaderLeaderboardItem, LeaderboardPeriod } from "@/types/net";
import { CardLabel } from "./MetaStatsParts";
import styles from "./MetaStats.module.css";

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
    <>
      <div className={styles.controls}>
        <input
          aria-label="查找矩阵 Leader"
          placeholder="输入领航名称或卡号"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <label className={styles.field}>
          加入指定 Leader
          <select value={extra?.code ?? ""} onChange={(e) => onPin(e.target.value)}>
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
          </select>
        </label>
        <button disabled={!rows || !ids.length || exporting} onClick={download}>
          {exporting ? "正在导出…" : "导出一图流"}
        </button>
        <span role="status">{message}</span>
      </div>
      {error ? (
        <p>{error}</p>
      ) : !rows ? (
        <p>正在加载对阵一图流…</p>
      ) : (
        <div className={styles.matrix} data-testid="leader-matchup-matrix-scroll">
          <table>
            <caption>行是我方，列是对手 · 少于 20 场以灰色显示</caption>
            <thead>
              <tr>
                <th>我方 ↓ / 对手 →</th>
                {leaders.map((l) => (
                  <th key={l.code}>
                    <CardLabel code={l.code} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {leaders.map((l) => {
                const opponents = new Map(rows[l.code]?.map((p) => [p.code, p]));
                return (
                  <tr key={l.code}>
                    <th>
                      <CardLabel code={l.code} />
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
                        <td key={id} data-shade={shade}>
                          <button
                            aria-label={nameOf(l.code) + " 对 " + nameOf(id)}
                            onClick={() => onPair(l.code, id)}
                          >
                            {l.code === id ? "镜像" : pct(p?.rate)}
                            <small>{p?.games ?? 0} 场</small>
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
    </>
  );
}
