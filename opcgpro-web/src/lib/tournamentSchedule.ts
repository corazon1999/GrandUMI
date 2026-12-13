import type { TournamentDetail } from "../types/tournament";

export const TOURNAMENT_CAPACITIES = [8, 16, 32, 64, 128, 256] as const;
export const TOURNAMENT_SWISS_ROUNDS = [3, 4, 5, 6, 7, 8, 9] as const;
export const TOURNAMENT_CUT_SIZES = [1, 2, 4, 8, 16, 32] as const;

export function recommendedTournamentSchedule(capacity: number) {
  return { rounds: Math.log2(capacity), cut: capacity <= 16 ? 4 : capacity <= 128 ? 8 : 16 };
}

export function tournamentStartSchedule(tournament: TournamentDetail, signed: number) {
  const count = Math.max(2, Math.min(tournament.capacity, signed));
  if (tournament.configuredSwissRounds === 0 || tournament.swissRounds === 0) {
    return { rounds: 0, cut: 2 ** Math.ceil(Math.log2(count)) };
  }
  return {
    rounds: tournament.configuredSwissRounds ?? Math.ceil(Math.log2(count)),
    cut: Math.min(tournament.configuredCutSize ?? recommendedTournamentSchedule(tournament.capacity).cut, 2 ** Math.floor(Math.log2(count))),
  };
}

export function tournamentCutLabel(cut: number) {
  return cut === 1 ? "瑞士轮第1名直接夺冠" : `前${cut}名晋级淘汰赛`;
}

export function tournamentFormatLabel(rounds: number, cut: number, bestOf = 1) {
  return rounds === 0 ? `纯单败 · BO${bestOf}` : `${rounds}轮瑞士轮 · ${tournamentCutLabel(cut)} · BO${bestOf}`;
}

export function tournamentSeriesRules(bestOf = 1) {
  return bestOf === 3
    ? "三局两胜，整桌共用计时。首局投骰，续局由上局败者选择先后手。平局不计胜场，原桌重新投骰。"
    : "一局定胜负。瑞士轮平局记双败，淘汰赛平局原桌重开。";
}
