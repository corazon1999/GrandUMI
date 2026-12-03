const version = "2026-12-02T06:00:00.0000000Z";

export async function installMetaStatsFixture(context, expanded = false) {
  const calls = [];
  await context.route("**/api/meta-stats?*", async (route) => {
    const query = new URL(route.request().url()).searchParams;
    const section = query.get("section");
    calls.push(section);
    if (section === "publicDecks") return route.fulfill({ json: [] });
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
    if (expanded) {
      const codes = ["OP01-001", "OP01-002", "OP01-003", "OP01-031", "OP01-060", "OP01-061", "OP01-062", "OP01-091", "OP02-001", "OP02-002", "OP02-025", "OP02-026", "OP02-049", "OP02-071", "OP02-072", "OP02-093", "OP03-001", "OP03-021", "OP03-022", "OP03-040", "OP03-058", "OP03-076", "OP03-077", "OP03-099", "OP04-001", "OP04-019", "OP04-020", "OP04-039", "OP04-040", "OP04-058", "OP05-001", "OP05-002", "OP05-022"];
      if (section === "board") data.items = codes.map((code, i) => ({
        ...row, code, games: 600 - 6 * i, usage: (600 - 6 * i) / 20000, averageTurns: 12,
      }));
      if (section === "pairs") data.push(...codes.filter(c => c !== code).map((code, i) => ({
        ...pair, code, mirror: false, games: 80 - 2 * i, rate: 0.6, firstRate: 0.55, secondRate: 0.65,
        firstGames: 40 - i, secondGames: 40 - i, averageTurns: 12,
      })));
      if (section === "decks") {
        data.samples = 4;
        data.cards = Array.from({ length: 23 }, (_, i) => ({
          code: "OP18-" + String(2 + i).padStart(3, "0"), games: 3, copies: 10, copyCounts: { 2: 1, 4: 2 },
        }));
      }
    }
    if (!data) throw Error("未识别的统计请求 " + section);
    await route.fulfill({ json: { version, since: "2026-11-25", until: "2026-12-02", data } });
  });
  return calls;
}
