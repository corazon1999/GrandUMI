using GrandUMI.Game;
using GrandUMI.Game.Stats;
using Microsoft.Data.Sqlite;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Xunit;

namespace GrandUMI.Tests;

public sealed class LeaderStatsStoreTests : IDisposable
{
    private readonly string _tempDir = Path.Combine(
        Path.GetTempPath(),
        "grandumi-leader-stats-tests",
        Guid.NewGuid().ToString("N"));

    [Fact]
    public void 公开统计来源使用显式白名单且未知来源默认关闭()
    {
        var expectedPublicKinds = new HashSet<MatchKind>
        {
            MatchKind.Matchmaking,
            MatchKind.Casual,
            MatchKind.CasualStandard,
            MatchKind.CasualWild,
            MatchKind.Ranked,
            MatchKind.RankedWild,
        };

        Assert.All(Enum.GetValues<MatchKind>(), matchKind =>
            Assert.Equal(expectedPublicKinds.Contains(matchKind), LeaderStatsEligibilityPolicy.IsPublicMatch(matchKind)));
    }

    [Fact]
    public void 只有显式公开模式计入且好友房间禁卡对局不污染榜单()
    {
        var now = new DateTime(2026, 8, 7, 8, 0, 0, DateTimeKind.Utc);
        var store = CreateStore();

        var publicKinds = new[]
        {
            MatchKind.Matchmaking,
            MatchKind.Casual,
            MatchKind.CasualStandard,
            MatchKind.CasualWild,
            MatchKind.Ranked,
            MatchKind.RankedWild,
        };
        foreach (var matchKind in publicKinds)
            store.RecordMatch(Match($"public-{matchKind}", now, matchKind, $"L-{matchKind}", "L-PUBLIC-OPPONENT", 0, 0, 8));

        store.RecordMatch(Match("room-code", now, MatchKind.RoomCode, "OP03-040", "L-ROOM", 0, 0, 20));
        store.RecordMatch(Match("friendly", now, MatchKind.Friendly, "OP03-040", "L-FRIEND", 0, 0, 20));
        store.RecordMatch(Match("unknown", now, MatchKind.UnknownHuman, "OP03-040", "L-UNKNOWN", 0, 0, 20));
        store.RecordMatch(Match("too-short", now, MatchKind.CasualWild, "L-SHORT", "L-OTHER", 0, 0, 4));
        store.RecordMatch(Match("min-turn", now, MatchKind.CasualStandard, "L-MIN-TURN", "L-OTHER", 0, 0, 5));
        store.RecordMatch(Match("long-game", now, MatchKind.CasualStandard, "L-LONG-GAME", "L-OTHER", 0, 0, 30));
        store.RecordMatch(Match("bot", now, MatchKind.Bot, "OP03-040", "L-BOT", 0, 0, 20));

        var result = store.GetLeaderboard("all", now);

        Assert.Equal(publicKinds.Length + 2, result.TotalMatches);
        Assert.All(publicKinds, matchKind =>
            Assert.Contains(result.Items, x => x.LeaderNumber == $"L-{matchKind}"));
        Assert.Contains(result.Items, x => x.LeaderNumber == "L-MIN-TURN");
        Assert.Contains(result.Items, x => x.LeaderNumber == "L-LONG-GAME");
        Assert.DoesNotContain(result.Items, x => x.LeaderNumber is "OP03-040" or "L-ROOM" or "L-FRIEND" or "L-UNKNOWN" or "L-SHORT" or "L-BOT");
    }

    [Fact]
    public void 重复对局幂等且相同账号对局不参与榜单()
    {
        var now = new DateTime(2026, 8, 7, 8, 0, 0, DateTimeKind.Utc);
        var store = CreateStore();
        var match = Match("same-id", now, MatchKind.Matchmaking, "L-A", "L-B", 0, 1, 8);

        Assert.True(store.RecordMatch(match));
        Assert.False(store.RecordMatch(match));
        Assert.True(store.RecordMatch(new LeaderMatchResult(
            "same-account",
            now,
            MatchKind.Friendly,
            "Alice",
            "alice",
            "L-A",
            "L-C",
            0,
            0,
            20,
            "测试")));

        var result = store.GetLeaderboard("all", now);
        Assert.Equal(1, result.TotalMatches);
        Assert.All(result.Items, x => Assert.Equal(1, x.Games));
    }

    [Fact]
    public void 时间窗口和二十场排名门槛正确生效()
    {
        var now = new DateTime(2026, 8, 7, 8, 0, 0, DateTimeKind.Utc);
        var store = CreateStore();
        for (var i = 0; i < LeaderStatsStore.MinimumRankedGames; i++)
        {
            store.RecordMatch(Match(
                $"recent-{i}",
                now.AddHours(-i),
                MatchKind.Matchmaking,
                "L-A",
                "L-B",
                0,
                i % 2,
                8));
        }
        store.RecordMatch(Match("old", now.AddDays(-8), MatchKind.Matchmaking, "L-C", "L-D", 0, 0, 8));

        var sevenDays = store.GetLeaderboard("7d", now);
        var all = store.GetLeaderboard("all", now);

        Assert.Equal(20, sevenDays.TotalMatches);
        Assert.Empty(sevenDays.Items);
        Assert.Equal(21, all.TotalMatches);
        Assert.Equal(1, Assert.Single(all.Items, x => x.LeaderNumber == "L-A").Rank);
        Assert.Equal(2, Assert.Single(all.Items, x => x.LeaderNumber == "L-B").Rank);
        Assert.True(Assert.Single(all.Items, x => x.LeaderNumber == "L-C").InsufficientSample);
    }

    [Theory]
    [InlineData("7d", "100", "7d", LeaderStatsStore.HundredGameFilterTier, 100)]
    [InlineData("30d", "300", "30d", LeaderStatsStore.ThreeHundredGameFilterTier, 300)]
    [InlineData("all", "500", "all", LeaderStatsStore.FiveHundredGameFilterTier, 500)]
    [InlineData("7d", "1000", "7d", LeaderStatsStore.ThousandGameFilterTier, 1000)]
    [InlineData("30d", "3000", "30d", LeaderStatsStore.ThreeThousandGameFilterTier, 3000)]
    [InlineData(null, "unexpected", "7d", LeaderStatsStore.FiveHundredGameFilterTier, 500)]
    [InlineData("unexpected", "all", "7d", LeaderStatsStore.AllFilterTier, 0)]
    [InlineData("30d", "all", "30d", LeaderStatsStore.AllFilterTier, 0)]
    public void 周期榜隐藏低于最低场次的领航且保留恰好达到门槛的领航(
        string? requestedPeriod,
        string? requestedFilterTier,
        string expectedPeriod,
        string expectedFilterTier,
        int minimumGames)
    {
        var now = new DateTime(2026, 9, 1, 8, 0, 0, DateTimeKind.Utc);
        var store = CreateStore();
        store.Initialize();
        var exactGames = Math.Max(1, minimumGames);
        SeedCountedMatches(store, "exact", "L-EXACT", "L-EXACT-OPPONENT", exactGames, now);
        if (minimumGames > 0)
            SeedCountedMatches(store, "below", "L-BELOW", "L-BELOW-OPPONENT", minimumGames - 1, now);

        var result = store.GetLeaderboard(requestedPeriod, now, requestedFilterTier);

        Assert.Equal(expectedPeriod, result.Period);
        Assert.Equal(expectedFilterTier, result.FilterTier);
        Assert.Equal(LeaderStatsStore.MinimumRankedGames, result.MinimumGames);
        Assert.Equal(minimumGames > 0 ? minimumGames * 2 - 1 : 1, result.TotalMatches);
        Assert.Equal(exactGames, Assert.Single(result.Items, x => x.LeaderNumber == "L-EXACT").Games);
        if (minimumGames > 0)
            Assert.DoesNotContain(result.Items, x => x.LeaderNumber is "L-BELOW" or "L-BELOW-OPPONENT");
        Assert.All(result.Items, x => Assert.True(x.Games >= minimumGames));
    }

    [Theory]
    [InlineData(LeaderStatsStore.HundredGameFilterTier)]
    [InlineData(LeaderStatsStore.ThreeHundredGameFilterTier)]
    [InlineData(LeaderStatsStore.FiveHundredGameFilterTier)]
    [InlineData(LeaderStatsStore.ThousandGameFilterTier)]
    [InlineData(LeaderStatsStore.ThreeThousandGameFilterTier)]
    [InlineData(LeaderStatsStore.AllFilterTier)]
    public void 新版固定场次档位不随统计周期变化(string filterTier)
    {
        Assert.Equal(filterTier, LeaderStatsStore.NormalizeFilterTier(filterTier, "7d"));
        Assert.Equal(filterTier, LeaderStatsStore.NormalizeFilterTier(filterTier, "30d"));
        Assert.Equal(filterTier, LeaderStatsStore.NormalizeFilterTier(filterTier, "all"));
    }

    [Fact]
    public void 旧版场次档位保留原周期语义且回包保留旧值()
    {
        Assert.Equal(LeaderStatsStore.HundredGameFilterTier,
            LeaderStatsStore.NormalizeFilterTier(LeaderStatsStore.LegacyRelaxedFilterTier, "7d"));
        Assert.Equal(LeaderStatsStore.ThreeHundredGameFilterTier,
            LeaderStatsStore.NormalizeFilterTier(LeaderStatsStore.LegacyRelaxedFilterTier, "30d"));
        Assert.Equal(LeaderStatsStore.FiveHundredGameFilterTier,
            LeaderStatsStore.NormalizeFilterTier(LeaderStatsStore.LegacyStandardFilterTier, "7d"));
        Assert.Equal(LeaderStatsStore.ThreeThousandGameFilterTier,
            LeaderStatsStore.NormalizeFilterTier(LeaderStatsStore.LegacyStandardFilterTier, "30d"));
        Assert.Equal(LeaderStatsStore.AllFilterTier,
            LeaderStatsStore.NormalizeFilterTier(LeaderStatsStore.LegacyStandardFilterTier, "all"));
        Assert.Equal(LeaderStatsStore.LegacyRelaxedFilterTier,
            LeaderStatsStore.NormalizeFilterTierForResponse(LeaderStatsStore.LegacyRelaxedFilterTier, "30d"));
        Assert.Equal(LeaderStatsStore.LegacyStandardFilterTier,
            LeaderStatsStore.NormalizeFilterTierForResponse(LeaderStatsStore.LegacyStandardFilterTier, "30d"));
    }

    [Fact]
    public void 相同周期各档位共用统计快照且按各自门槛生成详情与矩阵()
    {
        var now = DateTime.UtcNow.AddMinutes(-1);
        var store = CreateStore();
        store.Initialize();
        SeedCountedMatches(
            store,
            "cache-tier",
            "L-100-A",
            "L-100-B",
            100,
            now);

        Assert.Throws<LeaderStatsNotReadyException>(() => store.GetLeaderboard("7d"));
        store.RefreshPublicSnapshot();
        var hundred = store.GetLeaderboard("7d", requestedFilterTier: LeaderStatsStore.HundredGameFilterTier);
        var fiveHundred = store.GetLeaderboard("7d", requestedFilterTier: LeaderStatsStore.FiveHundredGameFilterTier);
        var hundredMatchups = store.GetMatchups(
            "L-100-A",
            "7d",
            requestedFilterTier: LeaderStatsStore.HundredGameFilterTier);
        var fiveHundredMatchups = store.GetMatchups(
            "L-100-A",
            "7d",
            requestedFilterTier: LeaderStatsStore.FiveHundredGameFilterTier);
        var hundredMatrix = store.GetMatchupMatrix(
            "7d",
            requestedFilterTier: LeaderStatsStore.HundredGameFilterTier);
        var fiveHundredMatrix = store.GetMatchupMatrix(
            "7d",
            requestedFilterTier: LeaderStatsStore.FiveHundredGameFilterTier);

        Assert.Equal(2, hundred.Items.Count);
        Assert.Empty(fiveHundred.Items);
        Assert.Equal(LeaderStatsStore.HundredGameFilterTier, hundredMatchups.FilterTier);
        Assert.Equal(2, hundredMatchups.Items.Count);
        Assert.Empty(fiveHundredMatchups.Items);
        Assert.Equal(2, hundredMatrix.Rows.Count);
        Assert.Empty(fiveHundredMatrix.Rows);

        Assert.Equal(hundred.GeneratedAtUtc, fiveHundred.GeneratedAtUtc);
        Assert.Equal(hundred.GeneratedAtUtc, hundredMatchups.GeneratedAtUtc);
        Assert.Equal(hundred.GeneratedAtUtc, fiveHundredMatrix.GeneratedAtUtc);
        store.RecordMatch(Match("new-game", now, MatchKind.Ranked, "L-100-A", "L-100-B", 1, 0, 8));
        Assert.Equal(100, store.GetLeaderboard("7d", requestedFilterTier: "100").TotalMatches);
        store.RefreshPublicSnapshot();
        var updated = store.GetLeaderboard("7d", requestedFilterTier: "100");
        Assert.Equal(101, updated.TotalMatches);
        var matrix = store.GetMatchupMatrix("7d", requestedFilterTier: "100");
        var matchup = Assert.Single(matrix.Rows.First(row => row.LeaderNumber == "L-100-B").Items,
            item => item.LeaderNumber == "L-100-A");
        Assert.Equal(101, matchup.Games);
        Assert.Equal(1, matchup.Wins);
    }

    [Fact]
    public void 统计源离线仍可切换全部档位并从磁盘恢复同一批结果()
    {
        Directory.CreateDirectory(_tempDir);
        var source = Path.Combine(_tempDir, "source.db");
        var local = Path.Combine(_tempDir, "local.db");
        var now = DateTime.UtcNow;
        using (var writer = new LeaderStatsStore(source))
        {
            for (var i = 0; i < 20; i++)
                writer.RecordMatch(Match($"recent-{i}", now.AddHours(-1), MatchKind.Ranked,
                    "A", "B", 0, 0, 8, ["CARD-A", "CARD-B"], ["CARD-C"]));
            writer.RecordMatch(Match("older", now.AddDays(-8), MatchKind.Ranked, "B", "B", 0, 1, 8,
                ["CARD-C"], ["CARD-C"]));
            writer.RecordMatch(Match("oldest", now.AddDays(-31), MatchKind.Ranked, "A", "B", 1, 0, 8));
        }
        using var store = new LeaderStatsStore(local, source);
        store.RefreshPublicSnapshot(() => new Dictionary<string, string> { ["A"] = "甲" });
        var original = store.GetLeaderboard("all");
        File.Move(source, source + ".offline");
        Assert.Throws<SqliteException>(() => store.RefreshPublicSnapshot());
        Assert.False(File.Exists(source));
        using var restored = new LeaderStatsStore(local, source);
        Assert.True(restored.RestorePublicSnapshot());
        foreach (var reader in new[] { store, restored })
        {
            foreach (var (period, count) in new[] { ("7d", 20), ("30d", 21), ("all", 22) })
            foreach (var tier in new[] { "100", "300", "500", "1000", "3000", "all" })
            {
                var board = reader.GetLeaderboard(period, requestedFilterTier: tier);
                var matrix = reader.GetMatchupMatrix(period, requestedFilterTier: tier);
                var details = reader.GetMatchups("B", period, requestedFilterTier: tier);
                Assert.Equal(original.GeneratedAtUtc, board.GeneratedAtUtc);
                Assert.Equal(board.GeneratedAtUtc, matrix.GeneratedAtUtc);
                Assert.Equal(board.GeneratedAtUtc, details.GeneratedAtUtc);
                Assert.Equal(count, board.TotalMatches);
                Assert.Equal("甲", board.ChampionNames!["A"]);
                Assert.Equal(period == "7d" ? 20 : 22, details.StartingHandSampleGames);
                Assert.Equal(1d, Assert.Single(details.StartingHandItems).Percentage);
                Assert.Equal(tier == "all" ? 2 : 0, matrix.Rows.Count);
                Assert.Equal(matrix.Rows.Count, details.Items.Count);
            }
        }
        using var differentSource = new LeaderStatsStore(local, source + ".other");
        Assert.False(differentSource.RestorePublicSnapshot());
        Assert.Throws<LeaderStatsNotReadyException>(() => differentSource.GetMatchupMatrix("all"));
    }

    [Fact]
    public async Task 后台统计期间查询即刻读上一版并在定时轮次完成后切换()
    {
        using var store = CreateStore();
        var now = DateTime.UtcNow;
        store.RecordMatch(Match("first", now, MatchKind.Ranked, "A", "B", 0, 0, 8));
        store.RefreshPublicSnapshot();
        store.RecordMatch(Match("second", now, MatchKind.Ranked, "A", "B", 1, 0, 8));
        using var cancel = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        using var release = new ManualResetEventSlim();
        var firstBuild = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var nextBuild = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var loop = store.RunPublicSnapshotLoopAsync(() =>
        {
            if (firstBuild.TrySetResult()) release.Wait(cancel.Token);
            else nextBuild.TrySetResult();
            return new Dictionary<string, string>();
        }, cancel.Token, TimeSpan.FromMilliseconds(50));
        try
        {
            await firstBuild.Task.WaitAsync(cancel.Token);
            var before = await Task.Run(() => store.GetLeaderboard("all")).WaitAsync(TimeSpan.FromSeconds(2));
            Assert.Equal(1, before.TotalMatches);
            release.Set();
            await nextBuild.Task.WaitAsync(cancel.Token);
            Assert.Equal(2, store.GetLeaderboard("all").TotalMatches);
        }
        finally
        {
            release.Set();
            cancel.Cancel();
            await loop;
        }
    }

    [Fact]
    public void 测试服独立写入且读取未迁移正式库时仍只展示公开匹配()
    {
        var now = new DateTime(2026, 8, 7, 8, 0, 0, DateTimeKind.Utc);
        Directory.CreateDirectory(_tempDir);
        var productionPath = Path.Combine(_tempDir, "production.db");
        var testPath = Path.Combine(_tempDir, "test.db");
        var productionStore = new LeaderStatsStore(productionPath);
        var testStore = new LeaderStatsStore(testPath, productionPath);

        for (var index = 0; index < LeaderStatsStore.MinimumRankedGames; index++)
        {
            productionStore.RecordMatch(Match(
                $"production-{index}",
                now,
                MatchKind.Matchmaking,
                "L-PROD-A",
                "L-PROD-B",
                0,
                index % 2,
                8,
                index == 0 ? ["PUBLIC-CARD"] : null));
        }
        productionStore.RecordMatch(Match(
            "legacy-private", now, MatchKind.Friendly, "OP03-040", "L-PROD-A", 0, 0, 20));
        testStore.RecordMatch(Match(
            "test-match", now, MatchKind.Matchmaking, "L-TEST-A", "L-TEST-B", 0, 0, 8));
        using (var connection = new SqliteConnection($"Data Source={productionPath}"))
        {
            connection.Open();
            using var command = connection.CreateCommand();
            // 模拟测试服先升级、正式只读数据源仍保留 v1 误标资格的部署窗口。
            command.CommandText = """
                UPDATE match_results
                SET counted = 1, exclude_reason = NULL, stats_version = 1
                WHERE match_id = 'legacy-private';
                INSERT INTO match_starting_hand_cards (match_id, player_index, card_number)
                VALUES ('legacy-private', 1, 'PRIVATE-CARD');
                """;
            command.ExecuteNonQuery();
        }

        var result = testStore.GetLeaderboard("all", now);
        var profile = testStore.GetPlayerProfile("Alice", "all", now);
        var favorites = testStore.GetFavoriteLeaders([HashAccount("Alice")]);
        var matchups = testStore.GetMatchups("L-PROD-A", "all", now);
        var matrix = testStore.GetMatchupMatrix("all", now);

        Assert.Equal(productionPath, testStore.LeaderboardDatabasePath);
        Assert.Equal(LeaderStatsStore.MinimumRankedGames, result.TotalMatches);
        Assert.Contains(result.Items, x => x.LeaderNumber == "L-PROD-A");
        Assert.DoesNotContain(result.Items, x => x.LeaderNumber == "L-TEST-A");
        Assert.DoesNotContain(result.Items, x => x.LeaderNumber == "OP03-040");
        Assert.Equal(LeaderStatsStore.MinimumRankedGames, profile.Games);
        Assert.DoesNotContain(profile.TopLeaders, x => x.LeaderNumber == "OP03-040");
        Assert.Equal("L-PROD-A", favorites[HashAccount("Alice")].LeaderNumber);
        Assert.Equal(1, matchups.StartingHandSampleGames);
        Assert.Contains(matchups.StartingHandItems, x => x.CardNumber == "PUBLIC-CARD");
        Assert.DoesNotContain(matchups.StartingHandItems, x => x.CardNumber == "PRIVATE-CARD");
        Assert.DoesNotContain(matrix.Rows, x => x.LeaderNumber == "OP03-040");
        Assert.True(testStore.ContainsMatch("test-match"));
        Assert.False(testStore.ContainsMatch("production-0"));
    }

    [Fact]
    public void 正式WAL锚点保持侧车供外部只读源访问并可幂等释放()
    {
        Directory.CreateDirectory(_tempDir);
        var productionPath = Path.Combine(_tempDir, "wal-anchor-production.db");
        var testPath = Path.Combine(_tempDir, "wal-anchor-test.db");
        var productionStore = new LeaderStatsStore(productionPath);
        using var testStore = new LeaderStatsStore(testPath, productionPath);

        productionStore.Initialize();
        Assert.False(productionStore.WalAnchorActive);

        // 已完成初始化的 Store 仍可在服务启动阶段显式升级为进程寿命锚点。
        productionStore.Initialize(keepWalAnchor: true);
        productionStore.RecordMatch(Match(
            "anchor-visible", new DateTime(2026, 8, 28, 12, 0, 0, DateTimeKind.Utc),
            MatchKind.Matchmaking, "L-ANCHOR-A", "L-ANCHOR-B", 0, 0, 8));

        Assert.True(productionStore.WalAnchorActive);
        Assert.True(File.Exists(productionPath + "-wal"));
        Assert.True(File.Exists(productionPath + "-shm"));
        testStore.RefreshPublicSnapshot();
        Assert.Equal(1, testStore.GetLeaderboard("all").TotalMatches);

        Parallel.For(0, 16, _ => productionStore.Dispose());
        Assert.False(productionStore.WalAnchorActive);
        Assert.Throws<ObjectDisposedException>(() => productionStore.Initialize(keepWalAnchor: true));
        Assert.Throws<ObjectDisposedException>(() => productionStore.RecordMatch(Match(
            "after-dispose", DateTime.UtcNow, MatchKind.Matchmaking,
            "L-A", "L-B", 0, 0, 8)));
    }

    [Fact]
    public void 对战前二十统计覆盖双方位置先后手镜像和排名边界()
    {
        var now = new DateTime(2026, 8, 8, 8, 0, 0, DateTimeKind.Utc);
        var store = CreateStore();
        const string target = "L-TARGET";

        for (var opponentIndex = 1; opponentIndex <= 19; opponentIndex++)
        {
            var opponent = $"L-{opponentIndex}";
            for (var gameIndex = 0; gameIndex < LeaderStatsStore.MinimumRankedGames; gameIndex++)
            {
                var targetIndex = gameIndex % 2;
                var targetWon = gameIndex < 12;
                var winner = targetWon ? targetIndex : 1 - targetIndex;
                var targetWentFirst = gameIndex % 4 < 2;
                var firstPlayer = targetWentFirst ? targetIndex : 1 - targetIndex;
                store.RecordMatch(Match(
                    $"top-{opponentIndex}-{gameIndex}",
                    now,
                    MatchKind.Matchmaking,
                    targetIndex == 0 ? target : opponent,
                    targetIndex == 1 ? target : opponent,
                    winner,
                    firstPlayer,
                    8));
            }
        }

        for (var gameIndex = 0; gameIndex < LeaderStatsStore.MinimumRankedGames; gameIndex++)
        {
            var firstPlayer = gameIndex % 2;
            var winner = gameIndex < 12 ? firstPlayer : 1 - firstPlayer;
            store.RecordMatch(Match(
                $"mirror-{gameIndex}", now, MatchKind.RankedWild, target, target, winner, firstPlayer, 10));
        }

        for (var gameIndex = 0; gameIndex < LeaderStatsStore.MinimumRankedGames - 1; gameIndex++)
        {
            store.RecordMatch(Match(
                $"unranked-{gameIndex}", now, MatchKind.CasualStandard, target, "L-20", 1, gameIndex % 2, 12));
        }

        var result = store.GetMatchups(target, "all", now);

        Assert.Equal(target, result.LeaderNumber);
        Assert.Equal(LeaderStatsStore.MatchupLeaderboardLimit, result.Items.Count);
        Assert.DoesNotContain(result.Items, x => x.LeaderNumber == "L-20");

        var opponentRow = Assert.Single(result.Items, x => x.LeaderNumber == "L-1");
        Assert.False(opponentRow.IsMirror);
        Assert.Equal(20, opponentRow.Games);
        Assert.Equal(12, opponentRow.Wins);
        Assert.Equal(8, opponentRow.Losses);
        Assert.Equal(0.6, opponentRow.WinRate!.Value, precision: 8);
        Assert.Equal(10, opponentRow.FirstGames);
        Assert.Equal(6, opponentRow.FirstWins);
        Assert.Equal(4, opponentRow.FirstLosses);
        Assert.Equal(0.6, opponentRow.FirstWinRate!.Value, precision: 8);
        Assert.Equal(10, opponentRow.SecondGames);
        Assert.Equal(6, opponentRow.SecondWins);
        Assert.Equal(4, opponentRow.SecondLosses);
        Assert.Equal(0.6, opponentRow.SecondWinRate!.Value, precision: 8);

        var mirrorRow = Assert.Single(result.Items, x => x.LeaderNumber == target);
        Assert.True(mirrorRow.IsMirror);
        Assert.Equal(20, mirrorRow.Games);
        Assert.Null(mirrorRow.WinRate);
        Assert.Null(mirrorRow.Wins);
        Assert.Null(mirrorRow.Losses);
        Assert.Equal(20, mirrorRow.FirstGames);
        Assert.Equal(12, mirrorRow.FirstWins);
        Assert.Equal(8, mirrorRow.FirstLosses);
        Assert.Equal(0.6, mirrorRow.FirstWinRate!.Value, precision: 8);
        Assert.Equal(20, mirrorRow.SecondGames);
        Assert.Equal(8, mirrorRow.SecondWins);
        Assert.Equal(12, mirrorRow.SecondLosses);
        Assert.Equal(0.4, mirrorRow.SecondWinRate!.Value, precision: 8);
    }

    [Fact]
    public void 对阵矩阵先后手统计始终采用行玩家视角且无交手保持空样本()
    {
        var now = new DateTime(2026, 9, 1, 8, 0, 0, DateTimeKind.Utc);
        var store = CreateStore();

        for (var gameIndex = 0; gameIndex < LeaderStatsStore.MinimumRankedGames; gameIndex++)
        {
            var firstPlayer = gameIndex < 8 ? 0 : 1;
            var winner = gameIndex switch
            {
                < 6 => 0,
                < 8 => 1,
                < 11 => 0,
                _ => 1,
            };
            store.RecordMatch(Match(
                $"perspective-{gameIndex}",
                now,
                MatchKind.Matchmaking,
                "L-A",
                "L-B",
                winner,
                firstPlayer,
                8));
            store.RecordMatch(Match(
                $"no-sample-{gameIndex}",
                now,
                MatchKind.Matchmaking,
                "L-C",
                "L-D",
                gameIndex % 2,
                gameIndex % 2,
                8));
        }

        var result = store.GetMatchupMatrix("all", now);
        var rowA = Assert.Single(result.Rows, row => row.LeaderNumber == "L-A");
        var rowB = Assert.Single(result.Rows, row => row.LeaderNumber == "L-B");
        var aAgainstB = Assert.Single(rowA.Items, item => item.LeaderNumber == "L-B");
        var bAgainstA = Assert.Single(rowB.Items, item => item.LeaderNumber == "L-A");

        Assert.Equal(8, aAgainstB.FirstGames);
        Assert.Equal(6, aAgainstB.FirstWins);
        Assert.Equal(2, aAgainstB.FirstLosses);
        Assert.Equal(0.75, aAgainstB.FirstWinRate!.Value, precision: 8);
        Assert.Equal(12, aAgainstB.SecondGames);
        Assert.Equal(3, aAgainstB.SecondWins);
        Assert.Equal(9, aAgainstB.SecondLosses);
        Assert.Equal(0.25, aAgainstB.SecondWinRate!.Value, precision: 8);

        Assert.Equal(aAgainstB.FirstGames, bAgainstA.SecondGames);
        Assert.Equal(aAgainstB.FirstGames, aAgainstB.FirstWins + bAgainstA.SecondWins);
        Assert.Equal(aAgainstB.SecondGames, bAgainstA.FirstGames);
        Assert.Equal(aAgainstB.SecondGames, aAgainstB.SecondWins + bAgainstA.FirstWins);
        Assert.Equal(0.75, bAgainstA.FirstWinRate!.Value, precision: 8);
        Assert.Equal(0.25, bAgainstA.SecondWinRate!.Value, precision: 8);

        var noSample = Assert.Single(rowA.Items, item => item.LeaderNumber == "L-C");
        Assert.Equal(0, noSample.Games);
        Assert.Equal(0, noSample.FirstGames);
        Assert.Equal(0, noSample.FirstWins);
        Assert.Equal(0, noSample.FirstLosses);
        Assert.Null(noSample.FirstWinRate);
        Assert.Equal(0, noSample.SecondGames);
        Assert.Equal(0, noSample.SecondWins);
        Assert.Equal(0, noSample.SecondLosses);
        Assert.Null(noSample.SecondWinRate);
    }

    [Fact]
    public void 起手留牌按换牌完成后的每局出现率统计并去重()
    {
        var now = new DateTime(2026, 8, 12, 8, 0, 0, DateTimeKind.Utc);
        var store = CreateStore();

        store.RecordMatch(Match(
            "hand-1", now, MatchKind.Matchmaking, "L-A", "L-B", 0, 0, 8,
            ["OP01-001", "OP01-001", "OP01-002"], ["OP01-003"]));
        store.RecordMatch(Match(
            "hand-2", now.AddMinutes(1), MatchKind.Matchmaking, "L-A", "L-C", 1, 1, 8,
            ["OP01-001", "OP01-004"], ["OP01-005"]));

        var result = store.GetMatchups("L-A", "all", now.AddMinutes(2));

        Assert.Equal(2, result.StartingHandSampleGames);
        var topCard = Assert.Single(result.StartingHandItems, item => item.CardNumber == "OP01-001");
        Assert.Equal(2, topCard.Games);
        Assert.Equal(1, topCard.Percentage, precision: 8);
        Assert.Equal(1, Assert.Single(result.StartingHandItems, item => item.CardNumber == "OP01-002").Games);
    }

    [Fact]
    public void 对阵矩阵取胜率榜前二十且双方胜率互补()
    {
        var now = new DateTime(2026, 8, 9, 8, 0, 0, DateTimeKind.Utc);
        var store = CreateStore();

        const int candidateLeaderCount = LeaderStatsStore.MatchupMatrixLeaderLimit + 1;
        for (var leaderIndex = 0; leaderIndex < candidateLeaderCount; leaderIndex++)
        {
            var leader = $"L-{leaderIndex:D2}";
            var opponent = $"L-{(leaderIndex + 1) % candidateLeaderCount:D2}";
            for (var gameIndex = 0; gameIndex < LeaderStatsStore.MinimumRankedGames; gameIndex++)
            {
                store.RecordMatch(Match(
                    $"matrix-{leaderIndex}-{gameIndex}",
                    now,
                    MatchKind.Matchmaking,
                    leader,
                    opponent,
                    0,
                    gameIndex % 2,
                    8));
            }
        }

        var leaderboard = store.GetLeaderboard("all", now);
        var result = store.GetMatchupMatrix("all", now);
        var expectedLeaders = leaderboard.Items
            .Where(item => item.Rank is not null)
            .Take(LeaderStatsStore.MatchupMatrixLeaderLimit)
            .Select(item => item.LeaderNumber)
            .ToArray();

        Assert.Equal(LeaderStatsStore.MatchupMatrixLeaderLimit, result.Rows.Count);
        Assert.True(result.Rows.Count > 12);
        Assert.Equal(expectedLeaders, result.Rows.Select(row => row.LeaderNumber));
        Assert.All(result.Rows, row => Assert.Equal(LeaderStatsStore.MatchupMatrixLeaderLimit, row.Items.Count));

        var leader0 = Assert.Single(result.Rows, row => row.LeaderNumber == "L-00");
        var leader1 = Assert.Single(result.Rows, row => row.LeaderNumber == "L-01");
        Assert.Equal(1, Assert.Single(leader0.Items, item => item.LeaderNumber == "L-01").WinRate);
        Assert.Equal(0, Assert.Single(leader1.Items, item => item.LeaderNumber == "L-00").WinRate);
        Assert.True(Assert.Single(leader0.Items, item => item.LeaderNumber == "L-00").IsMirror);
        var excludedLeader = leaderboard.Items
            .Where(item => item.Rank is not null)
            .Skip(LeaderStatsStore.MatchupMatrixLeaderLimit)
            .First()
            .LeaderNumber;
        Assert.DoesNotContain(result.Rows, row => row.LeaderNumber == excludedLeader);
    }

    [Fact]
    public void 个人详情按账号聚合胜负常用领航和趋势()
    {
        var now = new DateTime(2026, 8, 8, 8, 0, 0, DateTimeKind.Utc);
        var store = CreateStore();
        store.RecordMatch(new LeaderMatchResult(
            "profile-1", now.AddDays(-1), MatchKind.Matchmaking,
            "Alice", "Bob", "L-A", "L-B", 0, 0, 10, "胜利"));
        store.RecordMatch(new LeaderMatchResult(
            "profile-2", now.AddDays(-2), MatchKind.RoomCode,
            "Bob", "Alice", "L-C", "L-A", 0, 0, 12, "失败"));
        store.RecordMatch(new LeaderMatchResult(
            "profile-3", now.AddDays(-3), MatchKind.Friendly,
            "Alice", "Carol", "L-D", "L-C", 0, 1, 15, "胜利"));
        store.RecordMatch(new LeaderMatchResult(
            "profile-old", now.AddDays(-40), MatchKind.Matchmaking,
            "Alice", "Bob", "L-A", "L-B", 0, 0, 10, "旧对局"));

        var result = store.GetPlayerProfile("alice", "30d", now);

        Assert.Equal(1, result.Games);
        Assert.Equal(1, result.Wins);
        Assert.Equal(0, result.Losses);
        Assert.Equal(1, result.WinRate, precision: 8);
        var favorite = Assert.Single(result.TopLeaders, item => item.LeaderNumber == "L-A");
        Assert.Equal(1, favorite.Games);
        Assert.Equal(1, favorite.Wins);
        Assert.Equal(10, result.Trend.Count);
        Assert.Equal(1, result.Trend.Sum(point => point.Games));

        var bob = store.GetPlayerProfile("Bob", "30d", now);
        Assert.Equal(1, bob.Games);
        Assert.Single(bob.TopLeaders);
    }

    [Fact]
    public void 个人详情返回本人所用全部领航并合并公开匹配模式()
    {
        var now = new DateTime(2026, 8, 31, 8, 0, 0, DateTimeKind.Utc);
        var store = CreateStore();
        var publicKinds = new[]
        {
            MatchKind.CasualStandard,
            MatchKind.CasualWild,
            MatchKind.Ranked,
            MatchKind.RankedWild,
        };
        for (var index = 0; index < publicKinds.Length; index++)
        {
            store.RecordMatch(Match(
                $"profile-all-leaders-{index}",
                now.AddMinutes(index),
                publicKinds[index],
                $"L-{index}",
                "L-OPPONENT",
                winner: index % 2,
                firstPlayer: index % 2,
                turnCount: 8));
        }
        store.RecordMatch(Match(
            "profile-private-excluded", now, MatchKind.Friendly,
            "L-PRIVATE", "L-OPPONENT", winner: 0, firstPlayer: 0, turnCount: 20));

        var profile = store.GetPlayerProfile("Alice", "all", now.AddMinutes(10));

        Assert.Equal(4, profile.Games);
        Assert.Equal(["L-0", "L-1", "L-2", "L-3"],
            profile.TopLeaders.Select(item => item.LeaderNumber).OrderBy(number => number));
        Assert.DoesNotContain(profile.TopLeaders, item => item.LeaderNumber == "L-PRIVATE");
    }

    [Fact]
    public void 公开排位榜可按账号哈希读取最常使用的Leader()
    {
        var now = new DateTime(2026, 8, 8, 8, 0, 0, DateTimeKind.Utc);
        var store = CreateStore();
        store.RecordMatch(Match("favorite-1", now, MatchKind.Matchmaking, "L-A", "L-B", 0, 0, 8));
        store.RecordMatch(Match("favorite-2", now.AddMinutes(1), MatchKind.Matchmaking, "L-A", "L-C", 1, 0, 8));
        store.RecordMatch(Match("favorite-3", now.AddMinutes(2), MatchKind.Matchmaking, "L-D", "L-B", 0, 0, 8));
        for (var index = 0; index < 5; index++)
            store.RecordMatch(Match($"private-favorite-{index}", now, MatchKind.Friendly, "OP03-040", "L-X", 0, 0, 20));

        var favorites = store.GetFavoriteLeaders(new[] { HashAccount("Alice"), HashAccount("Bob"), "missing" });

        var alice = favorites[HashAccount("Alice")];
        Assert.Equal("L-A", alice.LeaderNumber);
        Assert.Equal(2, alice.Games);
        Assert.Equal(1, alice.Wins);
        Assert.NotEqual("OP03-040", alice.LeaderNumber);
        Assert.Equal("L-B", favorites[HashAccount("Bob")].LeaderNumber);
        Assert.DoesNotContain("missing", favorites.Keys);
    }

    [Fact]
    public void 个人详情响应使用前端约定的驼峰字段()
    {
        var method = typeof(WebSocketBridge).GetMethod(
            "BuildPlayerProfileStatsResponse",
            BindingFlags.NonPublic | BindingFlags.Static);
        Assert.NotNull(method);

        var snapshot = new PlayerProfileStatsSnapshot(
            "30d",
            new DateTime(2026, 8, 8, 8, 0, 0, DateTimeKind.Utc),
            new DateTime(2026, 7, 9, 8, 0, 0, DateTimeKind.Utc),
            3,
            2,
            1,
            2d / 3d,
            2,
            0.5,
            1,
            1,
            new[]
            {
                new PlayerLeaderStatsItem("OP01-001", 3, 2, 1, 2d / 3d, 1, 2, 0.5, 1, 1),
            },
            new[]
            {
                new PlayerStatsTrendPoint("08/08", 3, 2, 2d / 3d),
            });

        var payload = method.Invoke(null, new object[] { snapshot });
        using var document = JsonDocument.Parse(JsonSerializer.Serialize(payload));
        var root = document.RootElement;
        var leader = root.GetProperty("topLeaders").EnumerateArray().Single();
        var trend = root.GetProperty("trend").EnumerateArray().Single();

        Assert.Equal("OP01-001", leader.GetProperty("leaderNumber").GetString());
        Assert.False(leader.TryGetProperty("LeaderNumber", out _));
        Assert.Equal("08/08", trend.GetProperty("label").GetString());
        Assert.False(trend.TryGetProperty("Label", out _));
    }

    [Fact]
    public void DisconnectFinishedMatchesAreExcludedFromLeaderboardAndPlayerStats()
    {
        var now = new DateTime(2026, 8, 11, 8, 0, 0, DateTimeKind.Utc);
        Directory.CreateDirectory(_tempDir);
        var databasePath = Path.Combine(_tempDir, "disconnect-filter.db");
        var store = new LeaderStatsStore(databasePath);

        store.RecordMatch(Match("normal", now, MatchKind.Matchmaking, "L-A", "L-B", 0, 0, 8));
        store.RecordMatch(new LeaderMatchResult(
            "disconnect", now, MatchKind.Matchmaking,
            "Alice", "Carol", "L-A", "L-C", 0, 0, 12, "Carol 断线超时"));
        store.RecordMatch(new LeaderMatchResult(
            "legacy-disconnect", now, MatchKind.Matchmaking,
            "Alice", "Dave", "L-A", "L-D", 0, 0, 12, "DisconnectTimeout"));
        using (var connection = new SqliteConnection($"Data Source={databasePath}"))
        {
            connection.Open();
            using var command = connection.CreateCommand();
            command.CommandText = "UPDATE match_results SET counted = 1 WHERE match_id = 'legacy-disconnect';";
            command.ExecuteNonQuery();
        }

        var leaderboard = store.GetLeaderboard("all", now);
        var profile = store.GetPlayerProfile("Alice", "all", now);

        Assert.Equal(1, leaderboard.TotalMatches);
        Assert.Equal(1, Assert.Single(leaderboard.Items, x => x.LeaderNumber == "L-A").Games);
        Assert.DoesNotContain(leaderboard.Items, x => x.LeaderNumber is "L-C" or "L-D");
        Assert.Equal(1, profile.Games);
        Assert.Equal(1, profile.Wins);
    }

    [Fact]
    public void 每日场次按UTC加八统计真人完成局并补齐空日期()
    {
        var store = CreateStore();
        store.RecordMatch(Match("day-25", new DateTime(2026, 8, 25, 15, 59, 0, DateTimeKind.Utc), MatchKind.Friendly, "L-A", "L-B", 0, 0, 2));
        store.RecordMatch(Match("day-26", new DateTime(2026, 8, 25, 16, 1, 0, DateTimeKind.Utc), MatchKind.Matchmaking, "L-A", "L-B", 0, 0, 8));
        store.RecordMatch(Match("bot", new DateTime(2026, 8, 25, 17, 0, 0, DateTimeKind.Utc), MatchKind.Bot, "L-A", "L-B", 0, 0, 8));

        var points = store.GetRecentDailyMatchCounts(3, new DateTime(2026, 8, 26, 1, 0, 0, DateTimeKind.Utc));

        Assert.Equal(["2026-08-24", "2026-08-25", "2026-08-26"], points.Select(point => point.Date));
        Assert.Equal([0, 1, 1], points.Select(point => point.Count));
    }

    [Fact]
    public void 第五至第七回合的历史对局在只读旧库与升级后均计入胜率()
    {
        var now = new DateTime(2026, 12, 2, 4, 0, 0, DateTimeKind.Utc);
        var sourcePath = Path.Combine(_tempDir, "v2-stats.db");
        using (var source = new LeaderStatsStore(sourcePath))
        {
            source.RecordMatch(Match("turn-4", now, MatchKind.Ranked, "L-A", "L-B", 0, 0, 4));
            source.RecordMatch(Match("turn-5", now, MatchKind.Ranked, "L-A", "L-B", 0, 0, 5));
            source.RecordMatch(Match("turn-7", now, MatchKind.Ranked, "L-A", "L-B", 1, 0, 7));
            source.RecordMatch(Match("same-account", now, MatchKind.Ranked, "L-A", "L-B", 0, 0, 7)
                with { Player1Account = "Alice" });
        }
        using (var connection = new SqliteConnection($"Data Source={sourcePath}"))
        {
            connection.Open();
            using var command = connection.CreateCommand();
            // 旧版先判定回合数，同账号短局也可能记录为对局过短。
            command.CommandText = """
                PRAGMA user_version = 2;
                DELETE FROM leader_stats_migrations WHERE version = 3;
                UPDATE match_results SET counted = 0, exclude_reason = 'too_short', stats_version = 2;
                """;
            command.ExecuteNonQuery();
        }

        using var reader = new LeaderStatsStore(Path.Combine(_tempDir, "reader.db"), sourcePath);
        Assert.Equal(2, reader.GetLeaderboard("all", now).TotalMatches);
        Assert.Equal(2, reader.GetPlayerProfile("Alice", "all", now).Games);
        reader.PublishMetaReports(now);
        var context = new Microsoft.AspNetCore.Http.DefaultHttpContext();
        context.Request.QueryString = new("?section=board");
        var report = Assert.IsAssignableFrom<Microsoft.AspNetCore.Http.IValueHttpResult>(
            reader.ReadMetaReport(context.Request.Query));
        var board = JsonSerializer.SerializeToElement(report.Value).GetProperty("data");
        Assert.Equal(2, board.GetProperty("total").GetInt32());
        var leader = board.GetProperty("items").EnumerateArray().Single(item => item.GetProperty("code").GetString() == "L-A");
        Assert.Equal(0.5, leader.GetProperty("rate").GetDouble());
        Assert.Equal(0.5, leader.GetProperty("adjusted").GetDouble());
        Assert.Equal((0L, "too_short", 2L), ReadEligibilityRows(sourcePath)["turn-5"]);

        using var upgraded = new LeaderStatsStore(sourcePath);
        upgraded.Initialize();
        var rows = ReadEligibilityRows(sourcePath);
        Assert.Equal((0L, "too_short", 3L), rows["turn-4"]);
        Assert.Equal((1L, (string?)null, 3L), rows["turn-5"]);
        Assert.Equal((1L, (string?)null, 3L), rows["turn-7"]);
        Assert.Equal((0L, "same_account", 3L), rows["same-account"]);
        Assert.Equal(2, upgraded.GetLeaderboard("all", now).TotalMatches);
    }

    [Fact]
    public void V1历史资格会原子重算且保留逐局事实和合法公开战绩()
    {
        var now = new DateTime(2026, 8, 26, 8, 0, 0, DateTimeKind.Utc);
        var databasePath = SeedLegacyV1Database(now);

        var store = new LeaderStatsStore(databasePath);
        store.Initialize();

        var rows = ReadEligibilityRows(databasePath);
        Assert.Equal((1L, (string?)null, 3L), rows["public"]);
        Assert.Equal((0L, "private_match", 3L), rows["friendly"]);
        Assert.Equal((0L, "private_match", 3L), rows["room-code"]);
        Assert.Equal((0L, "unsupported_match_kind", 3L), rows["unknown"]);
        Assert.Equal((0L, "bot", 3L), rows["bot"]);
        Assert.Equal((0L, "no_winner", 3L), rows["no-winner"]);
        Assert.Equal((0L, "disconnect", 3L), rows["disconnect"]);
        Assert.Equal((0L, "too_short", 3L), rows["too-short"]);
        Assert.Equal((0L, "same_account", 3L), rows["same-account"]);

        var leaderboard = store.GetLeaderboard("all", now);
        var namiMatchups = store.GetMatchups("OP03-040", "all", now);
        Assert.Equal(1, leaderboard.TotalMatches);
        Assert.Contains(leaderboard.Items, item => item.LeaderNumber == "L-PUBLIC");
        Assert.DoesNotContain(leaderboard.Items, item => item.LeaderNumber == "OP03-040");
        Assert.Equal(0, namiMatchups.StartingHandSampleGames);

        using (var connection = new SqliteConnection($"Data Source={databasePath}"))
        {
            connection.Open();
            Assert.Equal(LeaderStatsStore.StatsVersion, ReadIntScalar(connection, "PRAGMA user_version;"));
            Assert.Equal(1, ReadIntScalar(connection,
                "SELECT COUNT(*) FROM leader_stats_migrations WHERE version = 3 AND description = 'minimum_counted_turn_5';"));
            Assert.Equal(rows.Count, ReadIntScalar(connection, "SELECT COUNT(*) FROM match_results;"));
            Assert.Equal(2, ReadIntScalar(connection, "SELECT COUNT(*) FROM match_starting_hand_cards;"));
            Assert.Equal("ok", ReadStringScalar(connection, "PRAGMA integrity_check;"));
        }

        // 重启重复执行不改变事实、不重复登记迁移。
        new LeaderStatsStore(databasePath).Initialize();
        Assert.Equal(
            rows.OrderBy(pair => pair.Key, StringComparer.Ordinal),
            ReadEligibilityRows(databasePath).OrderBy(pair => pair.Key, StringComparer.Ordinal));
    }

    [Fact]
    public void 兼容触发器会约束旧格式写入且重复对局仍幂等()
    {
        var now = new DateTime(2026, 8, 26, 8, 0, 0, DateTimeKind.Utc);
        var databasePath = SeedLegacyV1Database(now);
        var store = new LeaderStatsStore(databasePath);
        store.Initialize();

        InsertLegacyV1Match(databasePath, "rollback-private", MatchKind.Friendly, "OP03-040", "L-FRIEND");
        InsertLegacyV1Match(databasePath, "rollback-public", MatchKind.RankedWild, "L-ROLLBACK", "L-OPPONENT");

        var rows = ReadEligibilityRows(databasePath);
        Assert.Equal((0L, "private_match", 3L), rows["rollback-private"]);
        Assert.Equal((1L, (string?)null, 3L), rows["rollback-public"]);
        Assert.False(store.RecordMatch(Match(
            "rollback-public", now, MatchKind.RankedWild, "L-CHANGED", "L-CHANGED-OPPONENT", 1, 1, 20)));

        var leaderboard = store.GetLeaderboard("all", now);
        Assert.Equal(2, leaderboard.TotalMatches);
        Assert.Contains(leaderboard.Items, item => item.LeaderNumber == "L-ROLLBACK");
        Assert.DoesNotContain(leaderboard.Items, item => item.LeaderNumber is "OP03-040" or "L-CHANGED");
    }

    [Fact]
    public async Task 多实例并发初始化会串行完成同一份可重入迁移()
    {
        var databasePath = SeedLegacyV1Database(new DateTime(2026, 8, 26, 8, 0, 0, DateTimeKind.Utc));
        var emptyDatabasePath = Path.Combine(_tempDir, "concurrent-empty.db");

        await Task.WhenAll(new[] { databasePath, emptyDatabasePath }.SelectMany(path =>
            Enumerable.Range(0, 8).Select(_ => Task.Run(() =>
            {
                var store = new LeaderStatsStore(path);
                store.Initialize();
            }))));

        var rows = ReadEligibilityRows(databasePath);
        Assert.Equal((0L, "private_match", 3L), rows["friendly"]);
        using var connection = new SqliteConnection($"Data Source={databasePath}");
        connection.Open();
        Assert.Equal(1, ReadIntScalar(connection,
            "SELECT COUNT(*) FROM leader_stats_migrations WHERE version = 3;"));
        Assert.Equal(1, ReadIntScalar(connection,
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'trigger' AND name = 'trg_match_results_upgrade_legacy_insert';"));
        Assert.Equal("ok", ReadStringScalar(connection, "PRAGMA integrity_check;"));

        using var emptyConnection = new SqliteConnection($"Data Source={emptyDatabasePath}");
        emptyConnection.Open();
        Assert.Equal(LeaderStatsStore.StatsVersion, ReadIntScalar(emptyConnection, "PRAGMA user_version;"));
        Assert.Equal("wal", ReadStringScalar(emptyConnection, "PRAGMA journal_mode;"));
        Assert.Equal("ok", ReadStringScalar(emptyConnection, "PRAGMA integrity_check;"));
    }

    [Fact]
    public void 较新数据库版本会拒绝旧程序写入而不是降级覆盖()
    {
        var databasePath = Path.Combine(_tempDir, "future-version.db");
        Directory.CreateDirectory(_tempDir);
        new LeaderStatsStore(databasePath).Initialize();
        using (var connection = new SqliteConnection($"Data Source={databasePath}"))
        {
            connection.Open();
            using var command = connection.CreateCommand();
            command.CommandText = $"PRAGMA user_version = {LeaderStatsStore.StatsVersion + 1};";
            command.ExecuteNonQuery();
        }

        var exception = Assert.Throws<InvalidOperationException>(() => new LeaderStatsStore(databasePath).Initialize());
        Assert.Contains("高于当前程序支持", exception.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void 迁移中途失败会整体回滚且修复结构后可安全重试()
    {
        var databasePath = Path.Combine(_tempDir, "interrupted-migration.db");
        Directory.CreateDirectory(_tempDir);
        using (var connection = new SqliteConnection($"Data Source={databasePath}"))
        {
            connection.Open();
            using var command = connection.CreateCommand();
            // 故意模拟旧库缺列：建迁移审计表之后，资格重算会失败。
            command.CommandText = """
                CREATE TABLE match_results (
                    match_id TEXT PRIMARY KEY,
                    ended_at_utc TEXT NOT NULL,
                    match_kind TEXT NOT NULL,
                    player0_key TEXT NOT NULL,
                    player1_key TEXT NOT NULL,
                    player0_leader TEXT NOT NULL,
                    player1_leader TEXT NOT NULL,
                    winner_index INTEGER NULL,
                    first_player_index INTEGER NOT NULL,
                    turn_count INTEGER NOT NULL,
                    finish_reason TEXT NOT NULL,
                    counted INTEGER NOT NULL,
                    exclude_reason TEXT NULL
                );
                INSERT INTO match_results VALUES (
                    'private-before-retry', '2026-08-26T08:00:00.0000000Z', 'Friendly',
                    'alice-key', 'bob-key', 'OP03-040', 'L-B', 0, 0, 20, '测试结束', 1, NULL
                );
                PRAGMA user_version = 1;
                """;
            command.ExecuteNonQuery();
        }

        var store = new LeaderStatsStore(databasePath);
        var exception = Assert.Throws<SqliteException>(() => store.Initialize());
        Assert.Contains("stats_version", exception.Message, StringComparison.OrdinalIgnoreCase);

        using (var connection = new SqliteConnection($"Data Source={databasePath}"))
        {
            connection.Open();
            Assert.Equal(1, ReadIntScalar(connection, "PRAGMA user_version;"));
            Assert.Equal(0, ReadIntScalar(connection,
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'leader_stats_migrations';"));

            using var repair = connection.CreateCommand();
            repair.CommandText = "ALTER TABLE match_results ADD COLUMN stats_version INTEGER NOT NULL DEFAULT 1;";
            repair.ExecuteNonQuery();
        }

        // 同一个 Store 在失败后仍可重试；成功时审计、触发器和版本号一次提交。
        store.Initialize();
        Assert.Equal((0L, "private_match", 3L), ReadEligibilityRows(databasePath)["private-before-retry"]);
        using var verified = new SqliteConnection($"Data Source={databasePath}");
        verified.Open();
        Assert.Equal(LeaderStatsStore.StatsVersion, ReadIntScalar(verified, "PRAGMA user_version;"));
        Assert.Equal(1, ReadIntScalar(verified,
            "SELECT COUNT(*) FROM leader_stats_migrations WHERE version = 3;"));
        Assert.Equal("ok", ReadStringScalar(verified, "PRAGMA integrity_check;"));
    }

    private string SeedLegacyV1Database(DateTime now)
    {
        Directory.CreateDirectory(_tempDir);
        var databasePath = Path.Combine(_tempDir, "legacy-v1.db");
        var seedStore = new LeaderStatsStore(databasePath);
        seedStore.RecordMatch(Match(
            "public", now, MatchKind.Matchmaking, "L-PUBLIC", "L-PUBLIC-OPPONENT", 0, 0, 20,
            ["PUBLIC-CARD"]));
        seedStore.RecordMatch(Match(
            "friendly", now, MatchKind.Friendly, "OP03-040", "L-FRIEND", 0, 0, 20));
        seedStore.RecordMatch(Match(
            "room-code", now, MatchKind.RoomCode, "OP03-040", "L-ROOM", 0, 0, 20));
        seedStore.RecordMatch(Match(
            "unknown", now, MatchKind.UnknownHuman, "OP03-040", "L-UNKNOWN", 0, 0, 20));
        seedStore.RecordMatch(Match(
            "bot", now, MatchKind.Bot, "OP03-040", "L-BOT", 0, 0, 20));
        seedStore.RecordMatch(new LeaderMatchResult(
            "no-winner", now, MatchKind.CasualWild,
            "Alice", "Bob", "L-NO-WINNER", "L-OTHER", null, 0, 20, "未分胜负"));
        seedStore.RecordMatch(new LeaderMatchResult(
            "disconnect", now, MatchKind.Ranked,
            "Alice", "Bob", "L-DISCONNECT", "L-OTHER", 0, 0, 20, "Bob 断线超时"));
        seedStore.RecordMatch(Match(
            "too-short", now, MatchKind.CasualStandard, "L-SHORT", "L-OTHER", 0, 0, 4));
        seedStore.RecordMatch(new LeaderMatchResult(
            "same-account", now, MatchKind.RankedWild,
            "Alice", " alice ", "L-SAME", "L-OTHER", 0, 0, 20, "测试结束"));

        using var connection = new SqliteConnection($"Data Source={databasePath}");
        connection.Open();
        using var command = connection.CreateCommand();
        command.CommandText = """
            DROP TRIGGER IF EXISTS trg_match_results_upgrade_legacy_insert;
            DELETE FROM leader_stats_migrations;
            PRAGMA user_version = 0;
            UPDATE match_results
            SET counted = 1,
                exclude_reason = NULL,
                stats_version = 1;
            INSERT INTO match_starting_hand_cards (match_id, player_index, card_number)
            VALUES ('friendly', 0, 'PRIVATE-CARD');
            """;
        command.ExecuteNonQuery();
        return databasePath;
    }

    private static void InsertLegacyV1Match(
        string databasePath,
        string matchId,
        MatchKind matchKind,
        string player0Leader,
        string player1Leader)
    {
        using var connection = new SqliteConnection($"Data Source={databasePath}");
        connection.Open();
        using var command = connection.CreateCommand();
        command.CommandText = """
            INSERT INTO match_results (
                match_id, ended_at_utc, match_kind,
                player0_key, player1_key, player0_leader, player1_leader,
                winner_index, first_player_index, turn_count, finish_reason,
                counted, exclude_reason, stats_version
            ) VALUES (
                $matchId, '2026-08-26T08:00:00.0000000Z', $matchKind,
                $player0Key, $player1Key, $player0Leader, $player1Leader,
                0, 0, 20, '旧程序写入',
                1, NULL, 1
            );
            """;
        command.Parameters.AddWithValue("$matchId", matchId);
        command.Parameters.AddWithValue("$matchKind", matchKind.ToString());
        command.Parameters.AddWithValue("$player0Key", HashAccount("Alice"));
        command.Parameters.AddWithValue("$player1Key", HashAccount("Bob"));
        command.Parameters.AddWithValue("$player0Leader", player0Leader);
        command.Parameters.AddWithValue("$player1Leader", player1Leader);
        command.ExecuteNonQuery();
    }

    private static Dictionary<string, (long Counted, string? ExcludeReason, long StatsVersion)> ReadEligibilityRows(
        string databasePath)
    {
        using var connection = new SqliteConnection($"Data Source={databasePath};Mode=ReadOnly");
        connection.Open();
        using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT match_id, counted, exclude_reason, stats_version
            FROM match_results
            ORDER BY match_id;
            """;
        var result = new Dictionary<string, (long, string?, long)>(StringComparer.Ordinal);
        using var reader = command.ExecuteReader();
        while (reader.Read())
        {
            result[reader.GetString(0)] = (
                reader.GetInt64(1),
                reader.IsDBNull(2) ? null : reader.GetString(2),
                reader.GetInt64(3));
        }
        return result;
    }

    private static int ReadIntScalar(SqliteConnection connection, string sql)
    {
        using var command = connection.CreateCommand();
        command.CommandText = sql;
        return Convert.ToInt32(command.ExecuteScalar());
    }

    private static string ReadStringScalar(SqliteConnection connection, string sql)
    {
        using var command = connection.CreateCommand();
        command.CommandText = sql;
        return Convert.ToString(command.ExecuteScalar()) ?? "";
    }

    [Fact]
    public void 环境分析跨期镜像缺失样本与版本固定()
    {
        using var store = CreateStore();
        var now = new DateTime(2026,12,2,4,0,0,DateTimeKind.Utc);
        var turns = Enumerable.Range(0,6).Select(_ => new List<string>()).ToArray();
        turns[0].Add("C1");
        var seat = new MetaSeatSample(["C1","C1","C2"], ["C1"], true, turns);
        var match = Match("公开排位",now.AddHours(-1),MatchKind.Ranked,"A","A",0,0,10,["C2"],["C1"])
            with { Meta=new MetaMatchSample([seat with { Attacks=4, AtLeader=3 },seat with { Deck=["C1","C2","C2","C2","C2","C2"] }],true) };
        store.RecordMatch(match);
        Assert.False(store.RecordMatch(match));
        store.RecordMatch(Match("旧数据",now.AddDays(-11),MatchKind.CasualWild,"A","B",1,0,12));
        store.RecordMatch(Match("好友",now,MatchKind.Friendly,"A","B",1,0,12));
        store.PublishMetaReports(now);
        JsonElement Read(string section,string more="")
        {
            var ctx=new Microsoft.AspNetCore.Http.DefaultHttpContext();
            ctx.Request.QueryString=new("?section="+section+"&leader=A"+more);
            var result=Assert.IsAssignableFrom<Microsoft.AspNetCore.Http.IValueHttpResult>(store.ReadMetaReport(ctx.Request.Query));
            return JsonSerializer.SerializeToElement(result.Value);
        }
        var board=Read("board");
        var version=board.GetProperty("version").GetString()!;
        var data=board.GetProperty("data");
        Assert.Equal(1,data.GetProperty("total").GetInt32());
        Assert.Equal(2,data.GetProperty("items")[0].GetProperty("players").GetInt32());
        var mirror=Read("pair","&opponent=A").GetProperty("data");
        Assert.True(mirror.GetProperty("mirror").GetBoolean());
        Assert.Equal(1,mirror.GetProperty("games").GetInt32());
        Assert.Equal(1,mirror.GetProperty("firstWins").GetInt32());
        Assert.Equal(JsonValueKind.Null,mirror.GetProperty("rate").ValueKind);
        Assert.Equal(2,Read("opening").GetProperty("data").GetProperty("redraws").GetInt32());
        var decks = Read("decks").GetProperty("data");
        Assert.Equal(2, decks.GetProperty("samples").GetInt32());
        var copies = decks.GetProperty("cards").EnumerateArray().Single(c => c.GetProperty("code").GetString() == "C2").GetProperty("copyCounts");
        Assert.Equal(1, copies.GetProperty("1").GetInt32());
        Assert.Equal(1, copies.GetProperty("5").GetInt32());
        var leader = data.GetProperty("items")[0];
        Assert.Equal(2, leader.GetProperty("distinctBuilds").GetInt32());
        Assert.Equal(2d, leader.GetProperty("effectiveBuilds").GetDouble());
        Assert.Equal(.75, leader.GetProperty("atLeader").GetDouble());
        Assert.Equal(10d, mirror.GetProperty("averageTurns").GetDouble());
        var historical = Read("board", "&period=all&era=all").GetProperty("data").GetProperty("items");
        Assert.Equal(32d / 3, historical[0].GetProperty("averageTurns").GetDouble());
        Assert.Equal(JsonValueKind.Null, historical[1].GetProperty("atLeader").ValueKind);
        Assert.Equal(2,Read("board","&period=all&era=all").GetProperty("data").GetProperty("total").GetInt32());
        Assert.Equal(1,Read("board","&period=all&era=all&level=elite").GetProperty("data").GetProperty("total").GetInt32());
        Assert.Equal(0,Read("board","&format=wild").GetProperty("data").GetProperty("total").GetInt32());
        Assert.Equal(0,Read("opening","&era=early&period=all").GetProperty("data").GetProperty("samples").GetInt32());
        store.RecordMatch(match with {MatchId="新一局"});
        store.PublishMetaReports(now.AddHours(1));
        Assert.Equal(2,Read("board").GetProperty("data").GetProperty("total").GetInt32());
        Assert.Equal(1,Read("board","&version="+Uri.EscapeDataString(version)).GetProperty("data").GetProperty("total").GetInt32());
    }

    private LeaderStatsStore CreateStore()
    {
        Directory.CreateDirectory(_tempDir);
        return new LeaderStatsStore(Path.Combine(_tempDir, "leader-stats.db"));
    }

    private static void SeedCountedMatches(
        LeaderStatsStore store,
        string idPrefix,
        string leader0,
        string leader1,
        int count,
        DateTime endedAtUtc)
    {
        using var connection = new SqliteConnection($"Data Source={store.DatabasePath}");
        connection.Open();
        using var transaction = connection.BeginTransaction();
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = """
            INSERT INTO match_results (
                match_id, ended_at_utc, match_kind,
                player0_key, player1_key, player0_leader, player1_leader,
                winner_index, first_player_index, turn_count, finish_reason,
                counted, exclude_reason, stats_version
            ) VALUES (
                $matchId, $endedAtUtc, 'Matchmaking',
                $player0Key, $player1Key, $player0Leader, $player1Leader,
                0, 0, 8, '测试结束',
                1, NULL, $statsVersion
            );
            """;
        var matchIdParameter = command.Parameters.Add("$matchId", SqliteType.Text);
        command.Parameters.AddWithValue("$endedAtUtc", endedAtUtc.ToString("O"));
        command.Parameters.AddWithValue("$player0Key", HashAccount("Alice"));
        command.Parameters.AddWithValue("$player1Key", HashAccount("Bob"));
        command.Parameters.AddWithValue("$player0Leader", leader0);
        command.Parameters.AddWithValue("$player1Leader", leader1);
        command.Parameters.AddWithValue("$statsVersion", LeaderStatsStore.StatsVersion);
        command.Prepare();

        for (var index = 0; index < count; index++)
        {
            matchIdParameter.Value = $"{idPrefix}-{index}";
            command.ExecuteNonQuery();
        }
        transaction.Commit();
    }

    private static LeaderMatchResult Match(
        string id,
        DateTime endedAtUtc,
        MatchKind kind,
        string leader0,
        string leader1,
        int winner,
        int firstPlayer,
        int turnCount,
        IReadOnlyList<string>? player0StartingHand = null,
        IReadOnlyList<string>? player1StartingHand = null)
        => new(
            id,
            endedAtUtc,
            kind,
            "Alice",
            "Bob",
            leader0,
            leader1,
            winner,
            firstPlayer,
            turnCount,
            "测试结束",
            player0StartingHand,
            player1StartingHand);

    private static string HashAccount(string account)
        => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(account.Trim().ToUpperInvariant()))).ToLowerInvariant();

    public void Dispose()
    {
        try { Directory.Delete(_tempDir, recursive: true); } catch { }
    }
}
