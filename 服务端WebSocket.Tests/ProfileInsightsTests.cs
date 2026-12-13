using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Reflection;
using System.Text.Json;
using GrandUMI.Game;
using GrandUMI.Game.Ranked;
using GrandUMI.Game.Stats;
using GrandUMI.Persistence;
using Microsoft.Data.Sqlite;
using Xunit;

namespace GrandUMI.Tests;

[Collection("权威在线会话隔离")]
public sealed class ProfileInsightsTests : IDisposable
{
    private readonly string _root;
    private readonly PlayerDataStore _players;
    private readonly LeaderStatsStore _stats;
    private readonly RankedStore _rank;
    private readonly DateTime _now = new(2026, 8, 12, 17, 0, 0, DateTimeKind.Utc);

    public ProfileInsightsTests()
    {
        var parent = Environment.GetEnvironmentVariable("GRANDUMI_TEST_TEMP_DIR")
            ?? Environment.GetEnvironmentVariable("GRANDUMI_TEST_TEMP_ROOT")
            ?? throw new InvalidOperationException("请用 GrandUmiTemp.ps1 设置 GRANDUMI_TEST_TEMP_DIR。");
        _root = Directory.CreateDirectory(Path.Combine(parent, $"profile-{Guid.NewGuid():N}")).FullName;
        _players = new PlayerDataStore(Path.Combine(_root, "players.db"));
        _players.Initialize();
        foreach (var account in new[] { "alice", "bob", "cathy" }) _players.Login(account);
        var path = Path.Combine(_root, "stats.db");
        _stats = new LeaderStatsStore(path);
        _rank = new RankedStore(Path.Combine(_root, "rank.db"), new LeaderChampionStore(path),
            _stats, true, RankedBountySettlementMode.Enabled);
    }

    public void Dispose()
    {
        _stats.Dispose();
        Directory.Delete(_root, true);
    }

    [Fact]
    public void 北京时间跨日按首局和末局合并且不混入他人和未来结算()
    {
        Assert.Empty(_rank.GetDailyRatings("alice", _now));
        var times = new[] { -61, -60, -60, -1, 1 };
        for (var i = 0; i < times.Length; i++)
            Assert.NotNull(_rank.RecordMatch($"m{i}", _now.AddMinutes(times[i]), "alice", "甲", "bob", "乙", i % 2));
        var days = _rank.GetDailyRatings("ALICE", _now);
        Assert.Equal(["2026-08-12", "2026-08-13"], days.Select(x => x.Day));
        Assert.Equal([1, 3], days.Select(x => x.Games));
        Assert.Equal(1500, days[0].Before);
        Assert.True(days[0].After > days[0].Before);
        Assert.Equal(days[0].After, days[1].Before);
        Assert.True(_rank.GetDailyRatings("bob", _now)[0].After < 1500);
        Assert.Empty(_rank.GetDailyRatings("cathy", _now));
        Assert.Empty(_rank.GetDailyRatings("alice", _now.AddDays(31)));
    }

    [Fact]
    public void 地区内先筛后排且段位人口覆盖全服前百之外()
    {
        Assert.Empty(_players.GetPublicRankRegions());
        var profile = _rank.SelectFaction("alice", "甲", RankedStore.PirateFaction, _now)!.Profile;
        using (var db = new SqliteConnection($"Data Source={Path.Combine(_root, "rank.db")};Pooling=False"))
        {
            db.Open();
            using var cmd = db.CreateCommand();
            cmd.CommandText = """
                UPDATE rank_profiles SET games=5,placement_games=5,rank_points=0;
                WITH RECURSIVE ids(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM ids WHERE n<101)
                INSERT INTO rank_profiles(season_id,account_key,display_name,rating,rating_deviation,volatility,
                    rank_points,highest_rank_points,placement_games,games,wins,losses,updated_at_utc)
                SELECT $season,printf('%064x',n),'选手'||n,1500,350,0.06,600,600,5,5,3,2,$now FROM ids;
                INSERT OR IGNORE INTO rank_factions SELECT account_key,'pirate',$now FROM rank_profiles;
                """;
            cmd.Parameters.AddWithValue("$season", profile.SeasonId);
            cmd.Parameters.AddWithValue("$now", _now.ToString("O"));
            cmd.ExecuteNonQuery();
        }
        Assert.True(_rank.TryRefreshLeaderboardSnapshot(_now));
        var global = _rank.GetSnapshot("alice", "甲", _now);
        Assert.Equal(102, Assert.Single(global.Leaderboard, x => x.IsCurrentPlayer).Rank);
        _players.SavePrivacy("Alice", new PlayerPrivacy(false, "CN", []));
        _players.SavePrivacy("bob", new PlayerPrivacy(false, "JP", []));
        var insights = _rank.GetRankInsights("alice", _players.GetPublicRankRegions(), "CN", _now);
        Assert.Equal(102, insights.Population.Sum(x => x.Count));
        Assert.Equal(101, insights.Population.Single(x => x.Tier == "海贼干部").Count);
        Assert.Equal(["CN"], insights.Regions);
        var local = Assert.Single(insights.Players);
        Assert.True(local.IsCurrentPlayer);
        Assert.Equal(1, local.Rank);
        Assert.Equal(1, local.FactionRank);
        _players.SavePrivacy("alice", new PlayerPrivacy(false, "", []));
        Assert.Empty(_rank.GetRankInsights("alice", _players.GetPublicRankRegions(), "CN", _now).Players);
    }

    [Fact]
    public void 各好友独立双向授权且解除关系与屏蔽立即撤销()
    {
        var link = "https://space.bilibili.com/12345";
        _players.SavePrivacy("alice", new PlayerPrivacy(true, "CN", [link]));
        var restarted = new PlayerDataStore(Path.Combine(_root, "players.db"));
        restarted.Initialize();
        Assert.True(restarted.GetPrivacy("alice").Invisible);
        Assert.True(restarted.IsInvisible("alice"));
        Assert.False(restarted.IsInvisible("bob"));
        Assert.False(restarted.GetPrivacy("bob").Invisible);
        Assert.Throws<PlayerDataValidationException>(() => _players.GetFriendCard("bob", "alice", new(true, true)));
        void Befriend(string friend)
        {
            _players.SendFriendRequest("alice", friend);
            Assert.True(_players.SendFriendRequest(friend, "alice").AutoAccepted);
        }
        Befriend("bob");
        Befriend("cathy");
        var denied = _players.GetFriendCard("bob", "alice");
        Assert.False(denied.CanReadStats);
        Assert.Empty(denied.Links);
        _players.GetFriendCard("alice", "bob", new(false, true));
        _players.GetFriendCard("alice", "cathy", new(true, false));
        Assert.Equal("bob", Assert.Single(_players.GetSocialLinkViewers("alice")));
        var bob = _players.GetFriendCard("bob", "ALICE");
        Assert.Equal(link, Assert.Single(bob.Links));
        Assert.False(bob.CanReadStats);
        var cathy = _players.GetFriendCard("cathy", "alice");
        Assert.Empty(cathy.Links);
        Assert.True(cathy.CanReadStats);
        Assert.False(_players.GetFriendCard("alice", "cathy").CanReadStats);
        _players.RemoveFriend("alice", "bob");
        Assert.Empty(_players.GetSocialLinkViewers("alice"));
        Befriend("bob");
        Assert.Empty(_players.GetFriendCard("bob", "alice").Links);
        _players.BlockPlayer("cathy", "alice");
        Assert.Throws<PlayerDataValidationException>(() => _players.GetFriendCard("cathy", "alice"));
        _players.UnblockPlayer("cathy", "alice");
        Befriend("cathy");
        Assert.False(_players.GetFriendCard("cathy", "alice").CanReadStats);
    }

    [Theory]
    [InlineData("ZZ", "https://github.com/test")]
    [InlineData("CN", "javascript:alert(1)")]
    [InlineData("CN", "https://space.bilibili.com.example.org/123")]
    [InlineData("CN", "https://user@github.com/test")]
    [InlineData("CN", "http://github.com/test")]
    [InlineData("CN", "https://www.youtube.com/redirect?q=example.org")]
    public void 拒绝无效地区和非受信主页(string region, string link)
    {
        Assert.Throws<PlayerDataValidationException>(() => _players.SavePrivacy("alice", new(true, region, [link])));
        Assert.False(_players.GetPrivacy("alice").Invisible);
        Assert.Empty(_players.GetPublicRankRegions());
    }

    [Fact]
    public void 赛后仅当局本人可以解析真人对手且不能跨局()
    {
        var me = new WsSession { Account = "alice" };
        var other = new WsSession { Account = "bob" };
        var observer = new WsSession { Account = "cathy" };
        var roomId = Guid.NewGuid().ToString("N");
        void Close(MatchKind kind) => WebSocketBridge.OnGameRoomClosed(roomId, [me.SessionId, other.SessionId],
            ["alice", "bob"], [observer.SessionId], true, kind, 7, "结束");
        try
        {
            Close(MatchKind.Ranked);
            Assert.Equal("bob", WebSocketBridge.ResolveSettlementOpponent(me, roomId));
            Assert.Equal("alice", WebSocketBridge.ResolveSettlementOpponent(other, roomId));
            Assert.Throws<PlayerDataValidationException>(() => WebSocketBridge.ResolveSettlementOpponent(observer, roomId));
            Assert.Throws<PlayerDataValidationException>(() => WebSocketBridge.ResolveSettlementOpponent(me, "别的房间"));
            me.Account = "cathy";
            Assert.Throws<PlayerDataValidationException>(() => WebSocketBridge.ResolveSettlementOpponent(me, roomId));
            me.Account = "alice";
            WebSocketBridge.OnGameChatParticipantJoined(me.SessionId);
            Assert.Throws<PlayerDataValidationException>(() => WebSocketBridge.ResolveSettlementOpponent(me, roomId));
            Close(MatchKind.Bot);
            Assert.Throws<PlayerDataValidationException>(() => WebSocketBridge.ResolveSettlementOpponent(me, roomId));
        }
        finally
        {
            foreach (var s in new[] { me, other, observer }) WebSocketBridge.OnGameChatParticipantJoined(s.SessionId);
        }
    }

    [Fact]
    public async Task 网关隐藏玩家在线状态并按真实好友关系裁剪回包()
    {
        const BindingFlags flags = BindingFlags.NonPublic | BindingFlags.Static;
        var bridge = typeof(WebSocketBridge);
        var sessions = (ConcurrentDictionary<string, WsSession>)bridge.GetField("Sessions", flags)!.GetValue(null)!;
        var index = (ConcurrentDictionary<string, string>)bridge.GetField("AccountIndex", flags)!.GetValue(null)!;
        var store = bridge.GetField("_playerDataStore", flags)!;
        var previous = store.GetValue(null);
        using var socket = WebSocket.CreateFromStream(new MemoryStream(), true, null, TimeSpan.Zero);
        var hidden = new WsSession { Account = "alice", Socket = socket, Invisible = true };
        var viewer = new WsSession { Account = "bob", Socket = socket };
        var sent = new TaskCompletionSource<JsonElement>(TaskCreationOptions.RunContinuationsAsynchronously);
        var packets = System.Threading.Channels.Channel.CreateUnbounded<JsonElement>();
        viewer.StartSender(message =>
        {
            var data = JsonSerializer.SerializeToElement(message.Data);
            if (data.GetProperty("proto").GetString() == "MsgPlayerList") sent.TrySetResult(data);
            if (data.GetProperty("proto").GetString() == "MsgProfileInsights") packets.Writer.TryWrite(data);
            return Task.CompletedTask;
        });
        async Task<JsonElement> Request(object input)
        {
            var fields = JsonSerializer.SerializeToElement(input).Deserialize<Dictionary<string, JsonElement>>()!;
            fields["requestId"] = JsonSerializer.SerializeToElement(Guid.NewGuid().ToString("N"));
            bridge.GetMethod("OnProfileInsights", flags)!.Invoke(null, [viewer, fields]);
            return await packets.Reader.ReadAsync().AsTask().WaitAsync(TimeSpan.FromSeconds(3));
        }
        try
        {
            store.SetValue(null, _players);
            foreach (var session in new[] { hidden, viewer })
            {
                session.MarkSeen();
                sessions[session.SessionId] = session;
                index[session.Account!] = session.SessionId;
            }
            var presence = bridge.GetMethod("PresenceOf", flags)!;
            Assert.Equal((false, "offline"), presence.Invoke(null, ["alice", false]));
            Assert.Equal((true, "idle"), presence.Invoke(null, ["alice", true]));
            bridge.GetMethod("OnPlayerList", flags)!.Invoke(null, [viewer, new Dictionary<string, JsonElement>()]);
            var response = await sent.Task.WaitAsync(TimeSpan.FromSeconds(3));
            Assert.DoesNotContain(response.GetProperty("players").EnumerateArray(), p => p.GetProperty("account").GetString() == "alice");
            _players.SavePrivacy("alice", new(true, "CN", ["https://github.com/player"]));
            var forged = new { action = "friend", account = "alice", friend = "alice", stats = true, links = true };
            Assert.False((await Request(forged)).GetProperty("result").GetBoolean());
            _players.SendFriendRequest("alice", "bob");
            _players.SendFriendRequest("bob", "alice");
            var denied = (await Request(forged)).GetProperty("data");
            Assert.Equal(JsonValueKind.Null, denied.GetProperty("stats").ValueKind);
            Assert.Empty(denied.GetProperty("links").EnumerateArray());
            Assert.DoesNotContain("github", (await Request(new { action = "privacy", account = "alice" })).GetRawText());
            _players.GetFriendCard("alice", "bob", new(false, true));
            var granted = (await Request(forged)).GetProperty("data");
            Assert.Equal("https://github.com/player", granted.GetProperty("links")[0].GetString());
            var malformed = await Request(new { action = "saveSharing", friend = "alice", stats = "true", links = true });
            Assert.False(malformed.GetProperty("result").GetBoolean());
            index.TryRemove("bob", out _);
            Assert.False((await Request(forged)).GetProperty("result").GetBoolean());
        }
        finally
        {
            store.SetValue(null, previous);
            foreach (var session in new[] { hidden, viewer })
            {
                sessions.TryRemove(session.SessionId, out _);
                index.TryRemove(session.Account!, out _);
            }
            await viewer.StopSenderAsync();
        }
    }
}
