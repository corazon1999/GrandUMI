import type { LeaderLeaderboardItem } from "../types/net";

export const HOME_WIN_MIN_GAMES = 100;
export const HOME_MARKET_LIMIT = 10;

export function summarizeHomeMarket(items: LeaderLeaderboardItem[]) {
  const byUsage = items.filter(item => item.games > 0).sort((a, b) =>
    b.games - a.games || a.leaderNumber.localeCompare(b.leaderNumber));
  const topUsage = byUsage.slice(0, HOME_MARKET_LIMIT);
  const others = byUsage.slice(HOME_MARKET_LIMIT);
  const otherGames = others.reduce((total, item) => total + item.games, 0);
  const appearances = topUsage.reduce((total, item) => total + item.games, otherGames);
  const topWin = byUsage.filter(item => item.games >= HOME_WIN_MIN_GAMES).sort((a, b) =>
    b.winRate - a.winRate || b.games - a.games || a.leaderNumber.localeCompare(b.leaderNumber)).slice(0, HOME_MARKET_LIMIT);
  return { topUsage, topWin, otherGames, otherCount: others.length, appearances };
}
