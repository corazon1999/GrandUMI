using System.IO.Compression;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.Data.Sqlite;

namespace GrandUMI.Game.Stats;

internal sealed class LeaderStatsNotReadyException() : InvalidOperationException("统计快照尚未就绪，请稍后刷新。");

public sealed partial class LeaderStatsStore
{
    private static readonly string[] PeriodKeys = ["all", "30d", "7d"];
    private static readonly string[] TierKeys = ["100", "300", "500", "1000", "3000", "all"];
    private static readonly JsonSerializerOptions SnapshotJson = new()
    {
        RespectRequiredConstructorParameters = true,
        RespectNullableAnnotations = true,
    };
    private readonly object _snapshotWriter = new();
    private PublicSnapshot? _publicSnapshot;
    private string SnapshotPath => _databasePath + ".public-v1.json.gz";

    private sealed record PublicSnapshot(string Source, Dictionary<string, PublishedPeriod> Periods,
        IReadOnlyDictionary<string, string> ChampionNames)
    {
        public PublishedTier Tier(string? requestedPeriod, string? filter)
        {
            var period = NormalizePeriod(requestedPeriod);
            return Periods[period].Tiers[NormalizeFilterTier(filter, period)];
        }
    }

    private sealed record PublishedPeriod(Dictionary<string, PublishedTier> Tiers,
        Dictionary<string, StartingHandStats> Hands);

    private sealed record PublishedTier(LeaderLeaderboardSnapshot Board, Dictionary<string, LeaderMatchupItem[]> Matchups)
    {
        [JsonIgnore]
        public LeaderMatchupMatrixSnapshot Matrix { get; } = new(Board.Period, Board.FilterTier,
            Board.GeneratedAtUtc, Board.SinceUtc, Board.Items.Where(x => x.Rank.HasValue)
                .Take(MatchupMatrixLeaderLimit).Select(x => new LeaderMatchupMatrixRow(x.LeaderNumber, Matchups[x.LeaderNumber])).ToArray());
        [JsonIgnore]
        public LeaderMatchupItem[] EmptyMatchups { get; } = Board.Items.Where(x => x.Rank.HasValue)
            .Take(MatchupLeaderboardLimit).Select(x => BuildMatchupItem(GameCounts.Empty, "", x)).ToArray();
    }

    private PublicSnapshot GetPublicSnapshot(DateTime? historicalTime)
    {
        // 指定时刻供离线核算使用。WebSocket 请求始终只读取已发布的版本。
        if (historicalTime.HasValue)
            return BuildPublicSnapshot(historicalTime.Value.ToUniversalTime(), null, CancellationToken.None);
        return Volatile.Read(ref _publicSnapshot) ?? throw new LeaderStatsNotReadyException();
    }

    internal bool RestorePublicSnapshot()
    {
        lock (_snapshotWriter)
        {
            ThrowIfDisposed();
            if (!File.Exists(SnapshotPath)) return false;
            using var file = File.OpenRead(SnapshotPath);
            using var gzip = new GZipStream(file, CompressionMode.Decompress);
            var saved = JsonSerializer.Deserialize<PublicSnapshot>(gzip, SnapshotJson);
            if (saved is null || saved.Source != _leaderboardDatabasePath
                || !PeriodKeys.All(key => saved.Periods.TryGetValue(key, out var period)
                    && TierKeys.All(tier => period.Tiers.ContainsKey(tier)))) return false;
            Volatile.Write(ref _publicSnapshot, saved);
            return true;
        }
    }

    internal void RefreshPublicSnapshot(Func<IReadOnlyDictionary<string, string>>? championNames = null,
        CancellationToken cancellation = default)
    {
        lock (_snapshotWriter)
        {
            var snapshot = BuildPublicSnapshot(DateTime.UtcNow, championNames, cancellation);
            var pending = SnapshotPath + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try
            {
                using (var file = new FileStream(pending, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                {
                    using (var gzip = new GZipStream(file, CompressionLevel.Fastest, leaveOpen: true))
                        JsonSerializer.Serialize(gzip, snapshot, SnapshotJson);
                    file.Flush(flushToDisk: true);
                }
                cancellation.ThrowIfCancellationRequested();
                File.Move(pending, SnapshotPath, overwrite: true);
                Volatile.Write(ref _publicSnapshot, snapshot);
            }
            finally { File.Delete(pending); }
        }
    }

    internal async Task RunPublicSnapshotLoopAsync(Func<IReadOnlyDictionary<string, string>> championNames,
        CancellationToken cancellation, TimeSpan? refreshInterval = null, bool publishMeta = false)
    {
        try
        {
            while (!cancellation.IsCancellationRequested)
            {
                var delay = refreshInterval ?? TimeSpan.FromHours(1);
                try
                {
                    await Task.Run(() =>
                    {
                        RefreshPublicSnapshot(championNames, cancellation);
                        if (publishMeta) PublishMetaReports(DateTime.UtcNow, cancellation);
                    }, cancellation);
                }
                catch (Exception) when (cancellation.IsCancellationRequested) { return; }
                catch (Exception ex)
                {
                    Console.Error.WriteLine($"[数据统计] 快照更新失败，30 秒后重试：{ex.Message}");
                    delay = TimeSpan.FromSeconds(30);
                }
                await Task.Delay(delay, cancellation);
            }
        }
        catch (OperationCanceledException) when (cancellation.IsCancellationRequested) { }
    }

    private PublicSnapshot BuildPublicSnapshot(DateTime now, Func<IReadOnlyDictionary<string, string>>? championNames,
        CancellationToken cancellation)
    {
        cancellation.ThrowIfCancellationRequested();
        Initialize();
        var periods = new[] { new PeriodStats("all", now, null), new PeriodStats("30d", now, now.AddDays(-30)),
            new PeriodStats("7d", now, now.AddDays(-7)) };
        // 私有只读连接使用自己的 WAL 读视图，后台扫描不占用对局写入锁，也不会建空的只读源库。
        using (var connection = new SqliteConnection(new SqliteConnectionStringBuilder(_leaderboardConnectionString)
            { Mode = SqliteOpenMode.ReadOnly, Cache = SqliteCacheMode.Private }.ToString()))
        {
            connection.Open();
            using var transaction = connection.BeginTransaction(deferred: true);
            ReadPublicMatches(connection, transaction, periods, cancellation);
            transaction.Commit();
        }
        cancellation.ThrowIfCancellationRequested();
        return new PublicSnapshot(_leaderboardDatabasePath, periods.ToDictionary(p => p.Period, p => p.Publish()),
            championNames?.Invoke() ?? new Dictionary<string, string>());
    }

    private static void ReadPublicMatches(SqliteConnection connection, SqliteTransaction transaction,
        PeriodStats[] periods, CancellationToken cancellation)
    {
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='match_starting_hand_cards'";
        var hasHands = command.ExecuteScalar() is not null;
        // 兼容没有留牌表的旧数据源。按对局和座位顺序读取，使一手多张牌只贡献一个样本。
        var handColumns = hasHands ? "h.player_index, h.card_number" : "NULL, NULL";
        var join = hasHands ? "LEFT JOIN match_starting_hand_cards h ON h.match_id = m.match_id" : "";
        var handOrder = hasHands ? ", h.player_index, h.card_number" : "";
        command.CommandText = $"""
            SELECT m.rowid, m.player0_leader, m.player1_leader, m.winner_index, m.first_player_index,
                   CASE WHEN m.ended_at_utc >= $seven THEN 3 WHEN m.ended_at_utc >= $thirty THEN 2 ELSE 1 END,
                   {handColumns}
            FROM match_results m NOT INDEXED {join}
            WHERE {BuildReadableEligibilitySql()} AND m.match_kind IN ({LeaderStatsEligibilityPolicy.PublicMatchKindsSql})
              AND m.finish_reason NOT LIKE '%断线%' AND LOWER(m.finish_reason) NOT LIKE '%disconnect%'
            ORDER BY m.rowid {handOrder};
            """;
        command.Parameters.AddWithValue("$seven", ToDatabaseUtc(periods[2].SinceUtc!.Value));
        command.Parameters.AddWithValue("$thirty", ToDatabaseUtc(periods[1].SinceUtc!.Value));
        using var reader = command.ExecuteReader();
        long? previousMatch = null;
        int? previousSeat = null;
        var leader0 = "";
        var leader1 = "";
        var periodCount = 0;
        while (reader.Read())
        {
            cancellation.ThrowIfCancellationRequested();
            var match = reader.GetInt64(0);
            if (match != previousMatch)
            {
                previousMatch = match;
                previousSeat = null;
                leader0 = reader.GetString(1);
                leader1 = reader.GetString(2);
                int? winner = reader.IsDBNull(3) ? null : reader.GetInt32(3);
                var first = reader.GetInt32(4);
                periodCount = reader.GetInt32(5);
                for (var i = 0; i < periodCount; i++) periods[i].AddMatch(leader0, leader1, winner, first);
            }
            if (reader.IsDBNull(6)) continue;
            var seat = reader.GetInt32(6);
            if (seat is not (0 or 1)) continue;
            var card = reader.GetString(7);
            for (var i = 0; i < periodCount; i++)
                periods[i].AddCard(seat == 0 ? leader0 : leader1, card, seat != previousSeat);
            previousSeat = seat;
        }
    }

    private sealed class PeriodStats(string period, DateTime generatedAtUtc, DateTime? sinceUtc)
    {
        public string Period { get; } = period;
        public DateTime GeneratedAtUtc { get; } = generatedAtUtc;
        public DateTime? SinceUtc { get; } = sinceUtc;
        public int TotalMatches { get; private set; }
        public Dictionary<string, GameCounts> Leaders { get; } = new(StringComparer.Ordinal);
        private readonly Dictionary<(string, string), GameCounts> _pairs = new();
        private readonly Dictionary<string, HandCounts> _hands = new(StringComparer.Ordinal);

        public void AddMatch(string leader0, string leader1, int? winner, int first)
        {
            TotalMatches++;
            CountsFor(Leaders, leader0).AddAppearance(winner == 0, first == 0, first == 1);
            CountsFor(Leaders, leader1).AddAppearance(winner == 1, first == 1, first == 0);
            var forward = CountsFor(_pairs, (leader0, leader1));
            if (leader0 == leader1)
                forward.AddMirror(winner == first, winner.HasValue && winner != first);
            else
            {
                forward.AddAppearance(winner == 0, first == 0, first != 0);
                CountsFor(_pairs, (leader1, leader0)).AddAppearance(winner == 1, first == 1, first != 1);
            }
        }

        public void AddCard(string leader, string card, bool firstCard)
        {
            if (!_hands.TryGetValue(leader, out var hand)) _hands[leader] = hand = new();
            if (firstCard) hand.Samples++;
            hand.Cards[card] = hand.Cards.GetValueOrDefault(card) + 1;
        }

        public PublishedPeriod Publish()
        {
            var tiers = new Dictionary<string, PublishedTier>();
            foreach (var key in TierKeys)
            {
                var board = BuildLeaderboard(this, key);
                var opponents = board.Items.Where(x => x.Rank.HasValue).Take(MatchupLeaderboardLimit).ToArray();
                var details = Leaders.Keys.ToDictionary(leader => leader, leader => opponents.Select(opponent =>
                    BuildMatchupItem(_pairs.GetValueOrDefault((leader, opponent.LeaderNumber)) ?? GameCounts.Empty,
                        leader, opponent)).ToArray());
                tiers.Add(key, new PublishedTier(board, details));
            }
            return new PublishedPeriod(tiers, _hands.ToDictionary(x => x.Key, x => x.Value.Publish()));
        }
    }

    private sealed class HandCounts
    {
        public int Samples;
        public readonly Dictionary<string, int> Cards = new(StringComparer.Ordinal);
        public StartingHandStats Publish() => new(Samples, Cards.OrderByDescending(x => x.Value)
            .ThenBy(x => x.Key, StringComparer.Ordinal).Take(StartingHandCardLimit)
            .Select(x => new LeaderStartingHandItem(x.Key, x.Value, x.Value / (double)Samples)).ToArray());
    }
}
