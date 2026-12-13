export interface ResultSummary {
  id: string;
  name: string;
  startsAt: number;
  players: number;
  swissRounds: number;
  hasCut: boolean;
  bestOf: 1 | 3;
  champion: { name: string; leader: string | null } | null;
}

export interface ResultPlayer {
  no: number;
  name: string;
  leader: string | null;
  placement: number;
  wins: number;
  losses: number;
  byes: number;
  deck: { number: string; count: number }[] | null;
}

export interface ResultMatch {
  number: number;
  first: number | null;
  second: number | null;
  outcome: "p0" | "p1" | "bye" | "void" | "doubleLoss" | null;
  wins0: number;
  wins1: number;
}

export type ResultDetail = {
  summary: ResultSummary;
  standings: ResultPlayer[];
  bracket: { number: number; tables: ResultMatch[] }[];
};
export type ResultPage = { items: ResultSummary[]; hasMore: boolean };

export function resultsHref(id?: string, stage = "", page = 1) {
  const query = new URLSearchParams();
  if (id) query.set("id", id);
  if (stage === "swiss" || stage === "cut") query.set("stage", stage);
  if (Number.isSafeInteger(page) && page > 1) query.set("page", String(page));
  return "/tournaments/results" + (query.size ? "?" + query : "");
}

export function resultFormat(t: Pick<ResultSummary, "swissRounds" | "hasCut" | "bestOf">) {
  const stage = t.swissRounds ? t.swissRounds + " 轮瑞士轮" + (t.hasCut ? "＋淘汰赛" : "") : "纯单败";
  return stage + " · BO" + t.bestOf;
}

export function roundTitle(tables: number) {
  if (tables === 1) return "决赛";
  if (tables === 2) return "半决赛";
  return tables * 2 + " 强赛";
}

// 即使实战局分与最终裁定不一致，也只按整桌结果标记胜者。
export function matchWinner(match: ResultMatch) {
  if (match.outcome === "p0" || match.outcome === "bye") return match.first;
  if (match.outcome === "p1") return match.second;
  return null;
}
