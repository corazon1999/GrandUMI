using System.Globalization;

namespace GrandUMI.Game.Ranked;

internal sealed record DailyRating(string Day, double Before, double After, int Games);
internal sealed record RankPopulation(string Tier, int Count);
internal sealed record RankInsights(
    IReadOnlyList<RankPopulation> Population,
    IReadOnlyList<string> Regions,
    IReadOnlyList<RankLeaderboardItem> Players,
    DateTime GeneratedAtUtc);

public sealed partial class RankedStore
{
    // 只读本人当季的真实结算，日内同一时刻按写入顺序决定首局和末局。
    internal IReadOnlyList<DailyRating> GetDailyRatings(string account, DateTime nowUtc)
    {
        Initialize();
        var now = nowUtc.ToUniversalTime();
        var since = now.AddHours(8).Date.AddDays(-29).AddHours(-8);
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT created_at_utc, rating_before, rating_after
            FROM rank_rating_events
            WHERE account_key=$key AND season_id=$season AND created_at_utc BETWEEN $since AND $now
            ORDER BY created_at_utc, id;
            """;
        command.Parameters.AddWithValue("$key", HashAccount(account));
        command.Parameters.AddWithValue("$season", SeasonAt(now).Id);
        command.Parameters.AddWithValue("$since", since.ToString("O", CultureInfo.InvariantCulture));
        command.Parameters.AddWithValue("$now", now.ToString("O", CultureInfo.InvariantCulture));
        var days = new List<DailyRating>();
        using var reader = command.ExecuteReader();
        while (reader.Read())
        {
            var day = reader.GetDateTime(0).AddHours(8).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
            var after = reader.GetDouble(2);
            if (days.Count == 0 || days[^1].Day != day)
                days.Add(new DailyRating(day, reader.GetDouble(1), after, 1));
            else
                days[^1] = days[^1] with { After = after, Games = days[^1].Games + 1 };
        }
        return days;
    }

    internal RankInsights GetRankInsights(string account, IReadOnlyDictionary<string, string> regions,
        string region, DateTime nowUtc)
    {
        var snapshot = GetCurrentPublicSnapshot(SeasonAt(nowUtc), nowUtc);
        var population = new Dictionary<string, int>();
        var available = new SortedSet<string>(StringComparer.Ordinal);
        var players = new List<RankLeaderboardItem>();
        var factionRanks = new Dictionary<string, int>();
        var key = HashAccount(account);
        var rank = 0;
        // 全服人口和可选地区均取自完整公共快照。先按地区筛选，再计算地区内名次并截取前百。
        foreach (var entry in snapshot.Items)
        {
            var row = entry.Item;
            population[row.Tier] = population.GetValueOrDefault(row.Tier) + 1;
            if (!regions.TryGetValue(entry.AccountKey, out var code)) continue;
            available.Add(code);
            if (region != code) continue;
            rank++;
            var factionRank = factionRanks[row.Faction] = factionRanks.GetValueOrDefault(row.Faction) + 1;
            var mine = entry.AccountKey == key;
            if (rank <= 100 || factionRank <= 100 || mine)
                players.Add(row with { Rank = rank, FactionRank = factionRank, IsCurrentPlayer = mine });
        }
        return new RankInsights(population.Select(x => new RankPopulation(x.Key, x.Value)).ToArray(),
            available.ToArray(), players, snapshot.GeneratedAtUtc);
    }
}
