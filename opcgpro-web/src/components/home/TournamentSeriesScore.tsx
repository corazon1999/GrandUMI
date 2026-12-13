import type { TournamentTable } from "@/types/tournament";

const labels = { p0: "甲胜", p1: "乙胜", draw: "平局" };

export default function SeriesScore({ table, bestOf }: { table: TournamentTable; bestOf?: number }) {
  const games = table.games ?? [];
  if (!table.player1 || (bestOf !== 3 && !games.some(game => game.outcome === "draw"))) return null;
  const current = !table.confirmed && table.status !== "manual" && table.status !== "waiting";
  return <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-primary-tint px-3 py-2 text-label-sm text-primary">
    <strong className="font-mono tabular-nums">甲 {table.wins0 ?? 0} 比 {table.wins1 ?? 0} 乙</strong>
    {current && <span>第{games.length + 1}局</span>}
    {games.map((game, index) => <span className="text-on-surface-muted" key={game.roomId}>第{index + 1}局 {labels[game.outcome]}</span>)}
    {table.confirmed && table.confirmedBy !== "system" && <span>以裁定结果为准</span>}
  </div>;
}
