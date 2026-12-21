using System.Collections.Concurrent;
using System.Diagnostics;
using System.Reflection;
using System.Text.Json;
using GrandUMI.Cards;
using GrandUMI.Effects.Rules;
using GrandUMI.Game;
using GrandUMI.Game.Logging;
using GrandUMI.Game.Tournaments;
using GrandUMI.Persistence;
using Xunit;
using Xunit.Abstractions;

namespace GrandUMI.Tests;

[Collection("持久化目录隔离")]
public sealed class TournamentConcurrencyTests(ITestOutputHelper output)
{
    [Theory]
    [InlineData(128, 0, "")]
    [InlineData(128, 6, "")]
    [InlineData(256, 0, "")]
    [InlineData(256, 7, "")]
    [InlineData(8, 0, "builtin")]
    [InlineData(8, 2, "cc")]
    [InlineData(8, 0, "摘要变化")]
    public Task 集中报名签到落座并分批建房(int playerCount, int historicalRounds, string previousRelease)
        => RunTournament(playerCount, historicalRounds, previousRelease, false);

    [Fact]
    public Task 三局两胜同桌自动续局由败者选择后手且重放一致()
        => RunTournament(8, 0, "", true);

    private async Task RunTournament(int playerCount, int historicalRounds, string previousRelease, bool series)
    {
        TestScene.New();
        var root = Path.Combine(Environment.GetEnvironmentVariable("GRANDUMI_TEST_TEMP_ROOT")!, "tournament-burst-" + Guid.NewGuid().ToString("N"));
        var previousPersist = Environment.GetEnvironmentVariable("GRANDUMI_PERSIST_DIR");
        var previousLogs = Environment.GetEnvironmentVariable("GRANDUMI_MATCH_LOG_DIR");
        var previousStore = TournamentRuntime.Store;
        var previousPlayers = BridgeField("_playerDataStore").GetValue(null);
        var previousAccess = BridgeField("_qqAccessStore").GetValue(null);
        var sessions = (ConcurrentDictionary<string, WsSession>)BridgeField("Sessions").GetValue(null)!;
        var accounts = (ConcurrentDictionary<string, string>)BridgeField("AccountIndex").GetValue(null)!;
        var opponents = (ConcurrentDictionary<string, string>)BridgeField("GameOpponent").GetValue(null)!;
        var captures = new Dictionary<string, WsSession>(StringComparer.Ordinal);
        var responses = new ConcurrentDictionary<string, TaskCompletionSource<JsonElement>>();
        var openingNotices = new ConcurrentDictionary<string, byte>();
        var seriesNotices = new ConcurrentDictionary<string, JsonElement>();
        var allPlayersNotified = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var roomIds = new HashSet<string>(StringComparer.Ordinal);
        var prefix = Guid.NewGuid().ToString("N")[..10];
        var entrants = Enumerable.Range(0, playerCount).Select(i => $"burst-{prefix}-{i}").ToArray();
        var tableCount = playerCount / 2;
        var manager = $"manager-{prefix}";
        var players = new PlayerDataStore(Path.Combine(root, "players.db"));
        var access = new QqAccessStore(players);
        var store = new TournamentStore(Path.Combine(root, "tournaments.db"));
        try
        {
            Environment.SetEnvironmentVariable("GRANDUMI_PERSIST_DIR", Path.Combine(root, "Persist"));
            Environment.SetEnvironmentVariable("GRANDUMI_MATCH_LOG_DIR", Path.Combine(root, "MatchLogs"));
            TournamentRuntime.Initialize(store);
            players.Initialize();
            foreach (var name in entrants.Append(manager)) players.Login(name);
            var authentication = new AccountAuthenticationStore(players);
            authentication.Initialize();
            access.Initialize();
            BridgeField("_playerDataStore").SetValue(null, players);
            BridgeField("_qqAccessStore").SetValue(null, access);

            var leader = CardDatabase.Get("OP15-001")!;
            var cards = CardDatabase.GetBySet("OP15").Where(c => c.Kind != CardKind.Leader && c.SharesColorWith(leader))
                .SelectMany(c => Enumerable.Repeat(c.Number, 4)).Take(50).ToArray();
            var deck = new StoredDeck { Name = "测试卡组", Leader = leader.Number, Cards = cards };
            var online = entrants.Append(manager).Select((name, i) => (Name: name, Qq: (8000000 + i).ToString())).ToArray();
            access.Import("测试管理员", JsonSerializer.Serialize(online.Select(entry => entry.Qq)));
            foreach (var entry in online)
            {
                Assert.True(authentication.Authenticate(entry.Name, "tournament-load-test", null).Success);
                Assert.True(access.EvaluateLogin(entry.Name, entry.Qq).Allowed);
                players.SaveDeck(entry.Name, deck);
                var session = new WsSession { Socket = null!, Account = entry.Name, PlayerName = entry.Name };
                session.StartSender(outbound =>
                {
                    if (outbound.Data is JsonElement notice && notice.TryGetProperty("proto", out var proto) && proto.ValueEquals("MsgTournamentSeries"))
                        seriesNotices[entry.Name] = notice;
                    if (outbound.Data is JsonElement response && response.TryGetProperty("requestId", out var key) &&
                        responses.TryRemove(key.GetString()!, out var completion))
                        completion.TrySetResult(response);
                    if (outbound.Data.GetType().GetProperty("proto")?.GetValue(outbound.Data) is "MsgGameStart" &&
                        openingNotices.TryAdd(entry.Name, 0) && openingNotices.Count == playerCount)
                        allPlayersNotified.TrySetResult();
                    return Task.CompletedTask;
                });
                captures.Add(entry.Name, session);
                Assert.True(sessions.TryAdd(session.SessionId, session));
                Assert.True(accounts.TryAdd(entry.Name, session.SessionId));
            }

            var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            var tournament = store.Execute(manager, "测试管理员", false, new TournamentCommand
            {
                Action = "apply", RequestId = "apply", Name = $"{playerCount} 人并发赛事", Capacity = playerCount, Format = "wild",
                BestOf = series ? 3 : 1, SwissRounds = series ? 0 : null,
                RegistrationOpensAt = now - 5_000, RegistrationClosesAt = now + 300_000, StartsAt = now + 600_000, Managers = [manager],
            }, now: now);
            var originalRulesId = previousRelease is "builtin" or "cc"
                ? "builtin-" + new string('a', 40)
                : CardRulesetManager.Current.Id;
            var originalRulesHash = previousRelease.Length > 0 ? new string('b', 64) : CardRulesetManager.Current.ManifestHash;
            var originalContentId = previousRelease == "cc" ? "cc-" + new string('c', 64) : "";
            tournament = store.Execute("platform-admin", "平台管理员", true, new TournamentCommand
            {
                Id = tournament.Id, Action = "approve", RequestId = "approve", Revision = tournament.Revision,
            }, now: now, rulesetId: originalRulesId, rulesetHash: originalRulesHash, contentRelease: originalContentId);
            var tournamentId = tournament.Id;

            Task<JsonElement> Send(string account, string action, long revision, string tableId = "", bool compact = true,
                string? requestId = null, int? knownRoundCount = null)
            {
                var key = requestId ?? Guid.NewGuid().ToString("N");
                var completion = new TaskCompletionSource<JsonElement>(TaskCreationOptions.RunContinuationsAsynchronously);
                Assert.True(responses.TryAdd(key, completion));
                var message = JsonSerializer.SerializeToUtf8Bytes(new
                {
                    proto = "MsgTournament", action, id = tournamentId, revision, tableId, requestId = key,
                    compactResponse = compact, knownRoundCount, deckName = deck.Name, confirmCheckin = true, confirmStart = true,
                });
                WebSocketBridge.Route(captures[account], message);
                return completion.Task.WaitAsync(TimeSpan.FromSeconds(20));
            }

            async Task<JsonElement[]> Burst(string action, long revision, IReadOnlyDictionary<string, string>? tables = null,
                int? knownRoundCount = null, string? label = null)
            {
                var started = Stopwatch.StartNew();
                var launch = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
                var requests = entrants.Select(async account =>
                {
                    await launch.Task;
                    var response = await Send(account, action, revision, tables?.GetValueOrDefault(account) ?? "",
                        knownRoundCount: knownRoundCount);
                    return (Response: response, Milliseconds: started.Elapsed.TotalMilliseconds);
                }).ToArray();
                launch.SetResult();
                try
                {
                    var completed = await Task.WhenAll(requests).WaitAsync(TimeSpan.FromSeconds(20));
                    var latencies = completed.Select(item => item.Milliseconds).Order().ToArray();
                    var p95 = latencies[(int)Math.Ceiling(latencies.Length * 0.95) - 1];
                    output.WriteLine($"{label ?? action} {playerCount} 次请求 P95 {p95:F0} 毫秒，最慢 {latencies[^1]:F0} 毫秒");
                    Assert.All(completed, item => Assert.True(item.Response.GetProperty("result").GetBoolean(), item.Response.GetRawText()));
                    return completed.Select(item => item.Response).ToArray();
                }
                catch (TimeoutException)
                {
                    output.WriteLine($"{label ?? action} 超过 20 秒，已接到 {requests.Count(request => request.IsCompletedSuccessfully)}/{playerCount} 个回执");
                    throw;
                }
            }

            var registrations = await Burst("register", tournament.Revision);
            Assert.All(registrations, response => Assert.Equal("registered", response.GetProperty("participant").GetProperty("mine").GetProperty("status").GetString()));
            tournament = store.Read(tournamentId);
            Assert.Equal(playerCount, tournament.Entrants.Count);
            var checkins = await Burst("checkin", tournament.Revision);
            Assert.All(checkins, response => Assert.True(response.GetProperty("participant").GetProperty("mine").GetProperty("checkedIn").GetBoolean()));
            var staleRound = await Send(manager, "openRound", tournament.Revision);
            Assert.False(staleRound.GetProperty("result").GetBoolean());
            Assert.Contains("赛事状态已更新", staleRound.GetProperty("logStr").GetString());

            var opened = await Send(manager, "openRound", store.Read(tournamentId).Revision);
            Assert.True(opened.GetProperty("result").GetBoolean(), opened.GetRawText());
            var blockedRoomId = previousRelease == "cc" ? Guid.NewGuid().ToString("N")[..12] : null;
            if (historicalRounds > 0)
            {
                // 还原后段轮次的历史数据量，当前轮仍通过正式配对及开桌流程。
                store.SystemUpdate(tournamentId, t =>
                {
                    var current = t.CurrentRound!;
                    var past = Enumerable.Range(1, historicalRounds).Select(number => new TournamentRound
                    {
                        Number = number, Status = "settled", PublishedAt = now - 3_600_000,
                        Tables = current.Tables.Select(table => new TournamentTable
                        {
                            Number = table.Number, Player0 = table.Player0, Player1 = table.Player1, Status = "finished",
                            Seated0 = true, Seated1 = true, Confirmed = true, Outcome = "p0", ConfirmedAt = now - 1_800_000,
                        }).ToList(),
                    });
                    current.Number = historicalRounds + 1;
                    t.Rounds.InsertRange(0, past);
                    if (blockedRoomId is not null)
                    {
                        var blocked = current.Tables[0];
                        blocked.Status = "blocked";
                        blocked.RoomId = blockedRoomId;
                        blocked.Reason = "赛事锁定的规则版本不可用，请裁判处理。";
                    }
                    return true;
                });
            }
            tournament = store.Read(tournamentId);
            Assert.Equal(playerCount, tournament.StartedEntrantCount);
            Assert.Equal(tableCount, tournament.CurrentRound!.Tables.Count);
            var tableIds = tournament.CurrentRound.Tables.SelectMany(t => new[] { t.Player0!, t.Player1! }.Select(p => (p, t.Id)))
                .ToDictionary(entry => entry.p, entry => entry.Id);
            var unchanged = await Burst("detail", tournament.Revision, label: "未变更详情");
            Assert.All(unchanged, response => Assert.True(response.GetProperty("unchanged").GetBoolean()));
            var legacy = await Send(entrants[0], "detail", 0, compact: false);
            Assert.Equal(playerCount, legacy.GetProperty("tournament").GetProperty("entrants").GetArrayLength());
            Assert.Equal(historicalRounds + 1, legacy.GetProperty("tournament").GetProperty("rounds").GetArrayLength());
            var recent = await Burst("detail", 0, knownRoundCount: historicalRounds + 1, label: "变更详情");
            Assert.All(recent, response =>
            {
                Assert.Equal(historicalRounds, response.GetProperty("roundsFrom").GetInt32());
                Assert.Equal(historicalRounds + 1, Assert.Single(response.GetProperty("tournament").GetProperty("rounds").EnumerateArray()).GetProperty("number").GetInt32());
            });

            var seats = await Burst("seat", tournament.Revision, tableIds);
            Assert.All(seats, response =>
            {
                Assert.True(response.GetRawText().Length < 2_000);
                Assert.False(response.TryGetProperty("tournament", out _));
                Assert.NotNull(response.GetProperty("participant").GetProperty("table").GetProperty("id").GetString());
            });
            var beforeStarts = store.Read(tournamentId);
            Assert.All(beforeStarts.CurrentRound!.Tables, table =>
            {
                Assert.Equal("starting", table.Status);
                Assert.True(table.Seated0 && table.Seated1);
                Assert.True(roomIds.Add(table.RoomId!));
            });
            var repeated = await Send(entrants[0], "seat", tournament.Revision, tableIds[entrants[0]], requestId: seats[0].GetProperty("requestId").GetString());
            Assert.True(repeated.GetProperty("result").GetBoolean());
            Assert.True((await Send(entrants[0], "seat", tournament.Revision, tableIds[entrants[0]])).GetProperty("result").GetBoolean());
            Assert.False((await Send(entrants[0], "seat", tournament.Revision, tableIds.Values.First(id => id != tableIds[entrants[0]]))).GetProperty("result").GetBoolean());
            Assert.Equal(beforeStarts.Revision, store.Read(tournamentId).Revision);

            // 从同一数据库启动新的赛事存储实例，开桌任务仍在，并沿用预分配的房间编号。
            TournamentRuntime.Initialize(new TournamentStore(Path.Combine(root, "tournaments.db")));
            var startWatch = Stopwatch.StartNew();
            using var runCancellation = new CancellationTokenSource();
            var run = TournamentRuntime.RunAsync(runCancellation.Token);
            try
            {
                await allPlayersNotified.Task.WaitAsync(TimeSpan.FromSeconds(20));
                startWatch.Stop();
                output.WriteLine($"{tableCount} 桌全部建房并向 {playerCount} 人发送开局通知，耗时 {startWatch.Elapsed.TotalMilliseconds:F0} 毫秒");
                Assert.True(startWatch.Elapsed < TimeSpan.FromSeconds(5), $"{tableCount} 桌全部开局超过 5 秒，实际 {startWatch.Elapsed.TotalMilliseconds:F0} 毫秒。");
                Assert.Equal(entrants.Order(StringComparer.Ordinal), openingNotices.Keys.Order(StringComparer.Ordinal));
            }
            finally
            {
                runCancellation.Cancel();
                await run;
            }
            var persisted = new TournamentStore(Path.Combine(root, "tournaments.db")).Read(tournamentId);
            Assert.Equal(originalRulesId, persisted.RulesetId);
            Assert.Equal(originalRulesHash, persisted.RulesetHash);
            Assert.Equal(originalContentId, persisted.ContentRelease);
            if (blockedRoomId is not null) Assert.Equal(blockedRoomId, persisted.CurrentRound!.Tables[0].RoomId);
            Assert.All(persisted.CurrentRound!.Tables, table =>
            {
                Assert.Equal("playing", table.Status);
                Assert.Empty(table.Reason);
                Assert.Contains(table.RoomId!, roomIds);
                var room = GameRoomManager.GetRoom(table.RoomId!);
                Assert.NotNull(room);
                Assert.Equal(MatchKind.Tournament, room.MatchKind);
                Assert.Equal(previousRelease.Length > 0 ? CardRulesetManager.BuiltIn.Id : originalRulesId, room.Engine.State.RulesetId);
            });
            Assert.Equal(playerCount, persisted.Audit.Count(entry => entry.Action == "seat"));
            if (series)
            {
                var first = persisted.CurrentRound.Tables[0];
                var room = GameRoomManager.GetRoom(first.RoomId!)!;
                Assert.NotEmpty(room.Engine.State.StartingDiceRounds);
                store.SaveDisconnectGrace(room.RoomId, 90_000, 74_000);
                GameRoomManager.HandleAction(room.PlayerSessionIds[1], "Surrender", JsonSerializer.SerializeToElement(new { }));
                for (var i = 0; i < 500 && GameRoomManager.GetRoom(room.RoomId) is not null; i++) await Task.Delay(10);
                Assert.Null(GameRoomManager.GetRoom(room.RoomId));
                var pending = store.Read(tournamentId).CurrentRound!.Tables[0];
                Assert.Equal("starting", pending.Status); Assert.Equal(1, pending.NextChooser);
                Assert.True(roomIds.Add(pending.RoomId!));
                var afterBreak = DateTimeOffset.FromUnixTimeMilliseconds(pending.Games[0].CompletedAt + 4050);
                if (afterBreak > DateTimeOffset.UtcNow) await Task.Delay(afterBreak - DateTimeOffset.UtcNow);
                Assert.Equal(2, seriesNotices.Count);
                Assert.Equal(1, seriesNotices[first.Player1!].GetProperty("wins0").GetInt32());
                await TournamentRuntime.StartPendingBatchAsync(DateTimeOffset.MinValue, CancellationToken.None);
                var next = store.Read(tournamentId).CurrentRound!.Tables[0];
                Assert.Equal("playing", next.Status); Assert.Equal(first.Id, next.Id); Assert.Equal(first.StartedAt, next.StartedAt);
                var continuation = GameRoomManager.GetRoom(next.RoomId!)!;
                Assert.NotNull(continuation); Assert.Equal(room.PlayerAccounts, continuation.PlayerAccounts);
                Assert.Equal(new long[] { 90_000, 74_000 }, continuation.DisconnectGraceRemainingMs);
                var state = continuation.Engine.State;
                Assert.Equal(1, state.StartingPlayerChooser); Assert.Empty(state.StartingDiceRounds);
                Assert.NotNull(state.StartingPlayerChoiceDeadlineUtc);
                var choose = JsonSerializer.SerializeToElement(new { goFirst = false });
                Assert.False(continuation.Engine.HandleAction(0, "ChooseFirstPlayer", choose));
                GameRoomManager.HandleAction(continuation.PlayerSessionIds[1], "ChooseFirstPlayer", choose);
                for (var i = 0; i < 300 && !state.StartingPlayerChosen; i++) await Task.Delay(10);
                await continuation.Engine.WaitSettledAsync();
                Assert.Equal(0, state.FirstPlayer);
                var raw = string.Join('\n', new[] { deck.Leader }.Concat(deck.Cards));
                // 按续局实际落盘的开局版本重放，同时核对调度前双方尚未设置生命。
                using var journal = new FileStream(RoomJournal.PathOf(next.RoomId!), FileMode.Open,
                    FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
                using var reader = new StreamReader(journal);
                using var header = JsonDocument.Parse((await reader.ReadLineAsync())!);
                var afterRedraw = header.RootElement.GetProperty("dealLifeAfterMulligan").GetBoolean();
                Assert.True(afterRedraw);
                Assert.All(state.Players, player => Assert.Empty(player.LifeArea));
                var replay = await MatchReplay.RebuildAsync(next.RoomId!, state.RngSeed, -1, (first.Player0!, raw), (first.Player1!, raw),
                    [new(1, "ChooseFirstPlayer", choose)], openingSetupAfterFirstPlayerChoice: true,
                    matchKind: MatchKind.Tournament, tournamentChooser: 1, dealLifeAfterMulligan: afterRedraw);
                Assert.Empty(replay.State.StartingDiceRounds); Assert.Equal(0, replay.State.FirstPlayer);
                Assert.Equal(state.Players[0].Hand.Select(c => c.Info.Number), replay.State.Players[0].Hand.Select(c => c.Info.Number));
                Assert.Equal(state.Players[1].Hand.Select(c => c.Info.Number), replay.State.Players[1].Hand.Select(c => c.Info.Number));
            }
        }
        finally
        {
            foreach (var id in roomIds) GameRoomManager.CleanupRoom(id);
            foreach (var session in captures.Values)
            {
                accounts.TryRemove(session.Account!, out _);
                sessions.TryRemove(session.SessionId, out _);
                opponents.TryRemove(session.SessionId, out _);
            }
            await Task.WhenAll(captures.Values.Select(s => s.StopSenderAsync()));
            await Task.WhenAll(roomIds.Select(id => Task.WhenAll(RoomJournal.DeleteDeferred(id), MatchLogRecorder.CloseDeferred(id))));
            TournamentRuntime.Initialize(previousStore!);
            BridgeField("_playerDataStore").SetValue(null, previousPlayers);
            BridgeField("_qqAccessStore").SetValue(null, previousAccess);
            Environment.SetEnvironmentVariable("GRANDUMI_PERSIST_DIR", previousPersist);
            Environment.SetEnvironmentVariable("GRANDUMI_MATCH_LOG_DIR", previousLogs);
            Directory.Delete(root, true);
        }
    }

    private static FieldInfo BridgeField(string name)
        => typeof(WebSocketBridge).GetField(name, BindingFlags.NonPublic | BindingFlags.Static)!;
}
