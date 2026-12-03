
namespace GrandUMI.Game.Stats;

public sealed partial class LeaderStatsStore
{
    private sealed class MetaCount
    {
        public int Games, Wins, First, FirstWins;
        public long TotalTurns;
        public void Add(bool win, bool first, int turns = 0)
        {
            TotalTurns += turns;
            Games++; if (win) Wins++;
            if (first) { First++; if (win) FirstWins++; }
        }
    }
    private sealed class MetaDeck
    {
        public MetaCount Count { get; } = new();
        public HashSet<int> Players { get; } = [];
    }
    private sealed class MetaCard
    {
        public int Decks, Copies, Initial, Kept, Final;
        public Dictionary<int, int> CopyCounts { get; } = [];
    }
    private sealed class MetaTurn
    {
        public int Samples;
        public Dictionary<string, int> Cards { get; } = new();
        public Dictionary<string, int> Combos { get; } = new();
    }
    private sealed class MetaLeader
    {
        public MetaCount Total { get; } = new();
        public HashSet<int> Players { get; } = [];
        public Dictionary<string, MetaCount> Pairs { get; } = new();
        public SortedDictionary<DateOnly, MetaCount> Days { get; } = new();
        public Dictionary<string, MetaCard> Cards { get; } = new();
        public Dictionary<string, MetaDeck> Decks { get; } = new();
        public Dictionary<int, MetaTurn> Curve { get; } = new();
        public int Hands, Samples, Redraws, Attacks, AtLeader;
        public DateOnly? HandSince, SampleSince;
    }
    private static TValue Counter<TKey, TValue>(IDictionary<TKey, TValue> source, TKey key) where TKey : notnull where TValue : new()
    {
        if (!source.TryGetValue(key, out var value)) source[key] = value = new();
        return value;
    }
    private static double? Rate(int wins, int games) => games == 0 ? null : wins / (double)games;
    private static double WilsonLower(int wins, int games)
    {
        var p = wins / (double)games;
        const double z = 1.96;
        return (p + z * z / (2 * games) - z * Math.Sqrt((p * (1 - p) + z * z / (4 * games)) / games)) / (1 + z * z / games);
    }
    private static object MetaRow(string code, MetaCount c, bool mirror = false) => new
    {
        code,
        games = c.Games,
        averageTurns = (double)c.TotalTurns / c.Games,
        wins = mirror ? (int?)null : c.Wins,
        rate = mirror ? null : Rate(c.Wins, c.Games),
        firstGames = c.First,
        firstWins = c.FirstWins,
        firstRate = Rate(c.FirstWins, c.First),
        secondGames = mirror ? c.Games : c.Games - c.First,
        secondWins = mirror ? c.Games - c.FirstWins : c.Wins - c.FirstWins,
        secondRate = mirror ? Rate(c.Games - c.FirstWins, c.Games) : Rate(c.Wins - c.FirstWins, c.Games - c.First),
        mirror
    };
    private static void AddMetaSeat(MetaLeader leader, MetaFact game, DateOnly day, int seat)
    {
        bool win = game.Winner == seat, first = game.First == seat;
        var player = seat == 0 ? game.P0 : game.P1;
        var opponent = seat == 0 ? game.L1 : game.L0;
        leader.Total.Add(win, first, game.Turns);
        leader.Players.Add(player);
        Counter(leader.Days, day).Add(win, first);
        if (game.L0 != game.L1 || first) Counter(leader.Pairs, opponent).Add(win, first, game.Turns);
        if (game.Hands[seat].Length > 0)
        {
            leader.Hands++;
            if (leader.HandSince is null || day < leader.HandSince) leader.HandSince = day;
            foreach (var card in game.Hands[seat]) Counter(leader.Cards, card).Final++;
        }
        if (game.Extra is not { Length: 2 } sample) return;
        var detail = sample[seat];
        if (detail.Deck.Cards.Length == 0) return;
        if (detail.Attacks is int attacks && detail.AtLeader is int atLeader)
        {
            leader.Attacks += attacks;
            leader.AtLeader += atLeader;
        }
        leader.Samples++;
        if (leader.SampleSince is null || day < leader.SampleSince) leader.SampleSince = day;
        if (detail.Redraw) leader.Redraws++;
        foreach (var card in detail.Opening)
        {
            var c = Counter(leader.Cards, card);
            c.Initial++; if (!detail.Redraw) c.Kept++;
        }
        foreach (var (card, copies) in detail.Deck.Cards)
        {
            var c = Counter(leader.Cards, card);
            c.Decks++;
            c.Copies += copies;
            c.CopyCounts[copies] = c.CopyCounts.GetValueOrDefault(copies) + 1;
        }
        var deck = Counter(leader.Decks, detail.Deck.Signature);
        deck.Count.Add(win, first); deck.Players.Add(player);
        var reached = Math.Min(detail.Turns.Length, Math.Min(6, detail.TurnsReached ?? (game.Turns + (first ? 1 : 0)) / 2));
        for (int i = 0; i < reached; i++)
        {
            var turn = Counter(leader.Curve, (first ? 0 : 6) + i);
            turn.Samples++;
            foreach (var card in detail.Turns[i].Cards) turn.Cards[card] = turn.Cards.GetValueOrDefault(card) + 1;
            var combo = detail.Turns[i].Combo;
            if (combo.Length > 0) turn.Combos[combo] = turn.Combos.GetValueOrDefault(combo) + 1;
        }
    }
    private static void WriteMetaBundle(MetaGroup[] groups, MetaGroup[] prior, Action<string, string, object> save, CancellationToken token)
    {
        var leaders = new Dictionary<string, MetaLeader>(StringComparer.Ordinal);
        var previous = new Dictionary<string, MetaCount>(StringComparer.Ordinal);
        var days = new SortedDictionary<DateOnly, int>();
        foreach (var group in prior)
            foreach (var match in group.Games)
            {
                Counter(previous, match.L0).Add(match.Winner == 0, match.First == 0);
                Counter(previous, match.L1).Add(match.Winner == 1, match.First == 1);
            }
        foreach (var group in groups)
        {
            token.ThrowIfCancellationRequested();
            days[group.Bucket.Day] = days.GetValueOrDefault(group.Bucket.Day) + group.Games.Count;
            foreach (var match in group.Games)
            {
                AddMetaSeat(Counter(leaders, match.L0), match, group.Bucket.Day, 0);
                AddMetaSeat(Counter(leaders, match.L1), match, group.Bucket.Day, 1);
            }
        }
        var total = days.Values.Sum();
        var previousTotal = prior.Sum(g => g.Games.Count);
        var environmentAtLeader = Rate(leaders.Values.Sum(l => l.AtLeader), leaders.Values.Sum(l => l.Attacks));
        var board = new List<object>();
        foreach (var (code, leader) in leaders.OrderByDescending(item => item.Value.Total.Games).ThenBy(item => item.Key, StringComparer.Ordinal))
        {
            token.ThrowIfCancellationRequested();
            var c = leader.Total;
            var rate = c.Wins / (double)c.Games;
            var previousCount = previous.GetValueOrDefault(code);
            var nonMirror = leader.Pairs.Where(pair => pair.Key != code).ToArray();
            var opponentGames = nonMirror.Sum(pair => pair.Value.Games);
            var strength = opponentGames == 0 ? (double?)null : nonMirror.Sum(pair => (double)pair.Value.Games * leaders[pair.Key].Total.Wins / leaders[pair.Key].Total.Games) / opponentGames;
            board.Add(new
            {
                code,
                games = c.Games,
                wins = c.Wins,
                averageTurns = (double)c.TotalTurns / c.Games,
                atLeader = Rate(leader.AtLeader, leader.Attacks),
                environmentAtLeader,
                upper = 1 - WilsonLower(c.Games - c.Wins, c.Games),
                distinctBuilds = leader.Decks.Count,
                effectiveBuilds = leader.Samples == 0 ? (double?)null :
                    (double)leader.Samples * leader.Samples / leader.Decks.Values.Sum(d => (double)d.Count.Games * d.Count.Games),
                rate,
                players = leader.Players.Count,
                usage = Rate(c.Games, 2 * total),
                firstGames = c.First,
                firstRate = Rate(c.FirstWins, c.First),
                secondGames = c.Games - c.First,
                secondRate = Rate(c.Wins - c.FirstWins, c.Games - c.First),
                lower = WilsonLower(c.Wins, c.Games),
                adjusted = strength.HasValue ? Math.Clamp(rate + strength.Value - 0.5, 0, 1) : (double?)null,
                delta = previousCount is null ? null : rate - Rate(previousCount.Wins, previousCount.Games),
                usageDelta = previousTotal == 0 ? null : Rate(c.Games, 2 * total) - Rate(previousCount?.Games ?? 0, 2 * previousTotal)
            });
            var opponents = leader.Pairs.OrderByDescending(p => p.Value.Games).ThenBy(p => p.Key, StringComparer.Ordinal).ToArray();
            var qualified = opponents.Where(p => p.Key != code && p.Value.Games >= 20).ToArray();
            object[] Rows(IEnumerable<KeyValuePair<string, MetaCount>> pairs) => pairs.Select(p => MetaRow(p.Key, p.Value, p.Key == code)).ToArray();
            save("overview", code, new
            {
                trend = days.Select(d => new
                {
                    date = d.Key,
                    games = leader.Days.GetValueOrDefault(d.Key)?.Games ?? 0,
                    rate = leader.Days.TryGetValue(d.Key, out var t) ? Rate(t.Wins, t.Games) : null,
                    usage = Rate(leader.Days.GetValueOrDefault(d.Key)?.Games ?? 0, d.Value * 2)
                }),
                common = Rows(opponents.Take(3)),
                favored = Rows(qualified.Where(p => Rate(p.Value.Wins, p.Value.Games) > .52).OrderByDescending(p => Rate(p.Value.Wins, p.Value.Games)).Take(3)),
                unfavored = Rows(qualified.Where(p => Rate(p.Value.Wins, p.Value.Games) < .48).OrderBy(p => Rate(p.Value.Wins, p.Value.Games)).Take(3))
            });
            save("pairs", code, Rows(opponents));
            save("decks", code, new
            {
                samples = leader.Samples,
                since = leader.SampleSince,
                cards = leader.Cards.Where(p => p.Value.Decks > 0).OrderByDescending(p => p.Value.Decks)
                    .ThenBy(p => p.Key, StringComparer.Ordinal)
                    .Select(p => new { code = p.Key, games = p.Value.Decks, copies = p.Value.Copies, copyCounts = p.Value.CopyCounts }),
                builds = leader.Decks.Where(p => p.Value.Players.Count >= 3).OrderByDescending(p => p.Value.Count.Games).Take(10)
                    .Select(p => new
                    {
                        signature = p.Key,
                        games = p.Value.Count.Games,
                        wins = p.Value.Count.Wins,
                        players = p.Value.Players.Count
                    })
            });
            save("opening", code, new
            {
                samples = leader.Samples,
                since = leader.SampleSince,
                redraws = leader.Redraws,
                hands = leader.Hands,
                handSince = leader.HandSince,
                cards = leader.Cards.Where(p => p.Value.Initial + p.Value.Final > 0).OrderByDescending(p => p.Value.Final).Select(p => new { code = p.Key, initial = p.Value.Initial, kept = p.Value.Kept, final = p.Value.Final }),
                turns = leader.Curve.OrderBy(p => p.Key).Select(p => new
                {
                    first = p.Key < 6,
                    turn = 1 + p.Key % 6,
                    samples = p.Value.Samples,
                    cards = p.Value.Cards.OrderByDescending(c => c.Value).ThenBy(c => c.Key).Take(10).Select(c => new { code = c.Key, count = c.Value }),
                    combos = p.Value.Combos.OrderByDescending(c => c.Value).ThenBy(c => c.Key).Take(5).Select(c => new { code = c.Key, count = c.Value })
                })
            });
        }
        save("board", "", new { total, items = board, trend = days.Select(d => new { date = d.Key, games = d.Value }) });
    }
}
