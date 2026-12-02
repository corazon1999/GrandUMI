const version = "2026-12-02T06:00:00.0000000Z";

export async function installMetaStatsFixture(context) {
  const calls = [];
  await context.route("**/api/meta-stats?*", async (route) => {
    const query = new URL(route.request().url()).searchParams;
    const section = query.get("section");
    calls.push(section);
    const code = query.get("leader") || "OP01-001";
    const row = {
      code,
      games: 600,
      players: 100,
      wins: 300,
      rate: 0.5,
      usage: 0.5,
      firstRate: 0.6,
      secondRate: 0.4,
      firstGames: 300,
      secondGames: 300,
      lower: 0.46,
      adjusted: 0.51,
      delta: null,
      usageDelta: null,
    };
    const pair = {
      code,
      mirror: true,
      games: 30,
      wins: null,
      rate: null,
      firstWins: 18,
      firstGames: 30,
      firstRate: 0.6,
      secondWins: 12,
      secondGames: 30,
      secondRate: 0.4,
    };
    const trend = [{ date: "2026-12-01", games: 600, rate: 0.5, usage: 0.5 }];
    const data = {
      board: {
        total: query.get("period") === "30d" ? 900 : 600,
        items: [
          { ...row, code: "OP01-001" },
          { ...row, code: "OP14-020" },
          { ...row, code: "OP01-003" },
          { ...row, code: "OP05-060" },
        ],
        trend,
      },
      overview: { trend, common: [pair], favored: [], unfavored: [] },
      pairs: [pair],
      pair,
      matrix: { "OP01-001": [pair], "OP14-020": [] },
      decks: { samples: 0, since: null, cards: [], builds: [] },
      opening: { samples: 0, since: null, hands: 0, handSince: null, redraws: 0, cards: [], turns: [] },
    }[section];
    if (!data) throw Error("未识别的统计请求 " + section);
    await route.fulfill({ json: { version, since: "2026-11-25", until: "2026-12-02", data } });
  });
  return calls;
}
