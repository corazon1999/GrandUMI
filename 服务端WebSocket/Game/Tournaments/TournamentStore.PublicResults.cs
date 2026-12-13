using System.Text.Json;
using System.Text.RegularExpressions;

namespace GrandUMI.Game.Tournaments;

// 公开协议只引用本场选手编号。不能把报名、对阵或卡组的持久化对象直接传给匿名访客。
internal sealed record ResultChampion(string Name, string? Leader);
internal sealed record ResultSummary(string Id, string Name, long StartsAt, int Players,
    int SwissRounds, bool HasCut, int BestOf, ResultChampion? Champion);
internal sealed record ResultPage(ResultSummary[] Items, bool HasMore);
internal sealed record ResultCard(string Number, int Count);
internal sealed record ResultPlayer(int No, string Name, string? Leader, int Placement,
    int Wins, int Losses, int Byes, ResultCard[]? Deck);
internal sealed record ResultMatch(int Number, int? First, int? Second, string? Outcome, int Wins0, int Wins1);
internal sealed record ResultRound(int Number, ResultMatch[] Tables);
internal sealed record ResultDetail(ResultSummary Summary, ResultPlayer[] Standings, ResultRound[] Bracket);

public sealed partial class TournamentStore
{
    private static bool ResultsFinal(Tournament t) =>
        t.Status == "completed" && t.ArchivedAt is null && t.Rounds.Count > 0 &&
        t.Rounds.All(r => r.Stage is "swiss" or "cut" && r.Status == "settled" && r.Tables.All(m => m.Confirmed)) &&
        t.Rounds.Any(r => r.Tables.Any(m => m.Player0 is not null || m.Player1 is not null)) &&
        t.Appeals.All(a => a.Status != "open");

    private static bool AwardEligible(TournamentStanding s) =>
        s.Status is "active" or "eliminated" && s.Placement is >= 1 and <= 3;

    private static void ChangeResultVisibility(Tournament t, string actor, bool admin, string action)
    {
        Require(t.Status == "completed" && t.ArchivedAt is null, "只能调整已结束且未归档赛事的公开设置。");
        if (action is "shareAwardDeck" or "hideAwardDeck")
        {
            var own = t.Entrants.FirstOrDefault(e => Same(e.Account, actor))
                ?? throw new InvalidOperationException("只能调整本人的获奖牌表。");
            if (action == "shareAwardDeck")
            {
                Require(ResultsFinal(t) && Standings(t).Any(s => Same(s.Account, actor) && AwardEligible(s)),
                    "仅最终名次前三的选手可授权展示本场报名牌表。");
                Require(PublicDeck(own) is not null, "这份报名牌表不完整，无法公开。");
            }
            own.ShareAwardDeck = action == "shareAwardDeck";
            return;
        }

        Require(CanHost(t, actor, admin), "仅举办者或赛事管理员可发布和撤回赛果。");
        if (action != "hideResults") Require(ResultsFinal(t), "请在全部比赛结算并处理完申诉后发布赛果。");
        t.ResultVisibility = action switch
        {
            "publishResults" => "results",
            "publishResultsWithDecks" => "decks",
            _ => "private",
        };
    }

    // 姓名可能以登录账号兜底，旧记录还可能把联系方式写进昵称或赛事名。
    private static bool SuitableLabel(string label) =>
        !string.IsNullOrWhiteSpace(label) && label.Length <= 60 &&
        !label.Any(char.IsControl) && !label.Contains('@') && !label.Contains('＠') &&
        label.Count(char.IsDigit) < 5 && !label.Contains("QQ", StringComparison.OrdinalIgnoreCase);

    private static string? CardNumber(string? number) => number is { Length: <= 10 } &&
        Regex.IsMatch(number, @"\A(?:(?:OP|EB|ST|PRB)[0-9]{2}|P)-[0-9]{3}\z") ? number : null;

    private static ResultCard[]? PublicDeck(TournamentEntrant entrant)
    {
        var deck = entrant.Deck;
        if (CardNumber(deck.Leader) is null || deck.Cards is not { Length: 50 } ||
            deck.Cards.Any(n => CardNumber(n) is null)) return null;
        return deck.Cards.GroupBy(n => n).OrderBy(g => g.Key, StringComparer.Ordinal)
            .Select(g => new ResultCard(g.Key, g.Count())).ToArray();
    }

    private sealed record ResultSeat(int No, string Name, TournamentEntrant Entrant);

    private static Dictionary<string, ResultSeat> ResultRoster(Tournament t)
    {
        var played = t.Rounds.SelectMany(r => r.Tables).SelectMany(m => new[] { m.Player0, m.Player1 })
            .OfType<string>().ToHashSet(StringComparer.OrdinalIgnoreCase);
        var entrants = t.Entrants.Where(e => played.Contains(e.Account)).ToArray();
        var duplicates = entrants.GroupBy(e => e.Name?.Trim() ?? "", StringComparer.OrdinalIgnoreCase)
            .Where(group => group.Count() > 1).Select(group => group.Key).ToHashSet(StringComparer.OrdinalIgnoreCase);
        return entrants.Select((e, index) =>
        {
            var no = index + 1;
            var name = SuitableLabel(e.Name) && !played.Contains(e.Name.Trim()) ? e.Name.Trim() : $"选手 {no}";
            if (duplicates.Contains(name)) name += $" · {no}号";
            return new ResultSeat(no, name, e);
        }).ToDictionary(s => s.Entrant.Account, StringComparer.OrdinalIgnoreCase);
    }

    private static ResultSummary Summary(Tournament t, Dictionary<string, ResultSeat> seats)
    {
        var champion = t.Champion is not null ? seats.GetValueOrDefault(t.Champion) : null;
        return new(t.Id, SuitableLabel(t.Name) ? t.Name : "社区赛事", t.ActualStartedAt ?? t.StartsAt, seats.Count,
            t.Rounds.Count(r => r.Stage == "swiss"), t.Rounds.Any(r => r.Stage == "cut"), t.BestOf,
            champion is null ? null : new(champion.Name, CardNumber(champion.Entrant.Deck.Leader)));
    }

    internal ResultDetail? ReadPublicResult(string id)
    {
        using var connection = Open();
        var t = ReadById(connection, null, id);
        if (t is null || t.ResultVisibility is not ("results" or "decks") || !ResultsFinal(t)) return null;
        var seats = ResultRoster(t);
        int? Number(string? account) => account is null ? null : seats.GetValueOrDefault(account)?.No;
        var standings = Standings(t).Where(s => s.Placement.HasValue && seats.ContainsKey(s.Account))
            .OrderBy(s => s.Placement).ThenBy(s => s.Rank).Select(s =>
            {
                var seat = seats[s.Account];
                var deck = t.ResultVisibility == "decks" && seat.Entrant.ShareAwardDeck && AwardEligible(s)
                    ? PublicDeck(seat.Entrant) : null;
                return new ResultPlayer(seat.No, seat.Name, CardNumber(seat.Entrant.Deck.Leader), s.Placement!.Value,
                    s.Wins, s.Losses, s.Byes, deck);
            }).ToArray();
        var bracket = t.Rounds.Where(r => r.Stage == "cut").Select(r => new ResultRound(r.Number,
            r.Tables.Select(m => new ResultMatch(m.Number, Number(m.Player0), Number(m.Player1),
                m.Outcome is "p0" or "p1" or "bye" or "void" or "doubleLoss" ? m.Outcome : null,
                m.Wins0, m.Wins1)).ToArray())).ToArray();
        return new(Summary(t, seats), standings, bracket);
    }

    internal ResultPage ReadPublicResults(int page, string stage)
    {
        const int size = 12;
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT document FROM tournaments
            WHERE json_extract(document,'$.status')='completed'
              AND json_extract(document,'$.archivedAt') IS NULL
              AND json_extract(document,'$.resultVisibility') IN ('results','decks')
              AND ($stage='' OR json_extract(document,'$.rounds[0].stage')=$stage)
            ORDER BY COALESCE(json_extract(document,'$.actualStartedAt'),json_extract(document,'$.startsAt')) DESC, id
            LIMIT $limit OFFSET $offset
            """;
        command.Parameters.AddWithValue("$stage", stage);
        command.Parameters.AddWithValue("$limit", size + 1);
        command.Parameters.AddWithValue("$offset", (long)(page - 1) * size);
        using var reader = command.ExecuteReader();
        var items = new List<ResultSummary>();
        for (var i = 0; reader.Read(); i++)
        {
            if (i == size) return new(items.ToArray(), true);
            var t = JsonSerializer.Deserialize<Tournament>(reader.GetString(0), JsonOptions)!;
            if (ResultsFinal(t)) items.Add(Summary(t, ResultRoster(t)));
        }
        return new(items.ToArray(), false);
    }
}
