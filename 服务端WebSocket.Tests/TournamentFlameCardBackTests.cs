using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using GrandUMI.Game.Snapshot;
using GrandUMI.Game.Tournaments;
using GrandUMI.Persistence;
using Xunit;

namespace GrandUMI.Tests;

public sealed partial class TournamentStoreTests
{
    [Fact]
    public void 烧烧卡背只授予核对的三场赛事排名且不会自动换装()
    {
        const string swiss = "95519c708d544e0b9b5880228b9e2195";
        const string cup1 = "2a8cfe217b2945dea02ece514a923ae1";
        const string cup2 = "baa1ed14ee574a5a93a410d06610651e";
        var path = Path.Combine(_root, "players.db");
        var players = new PlayerDataStore(path);
        players.Initialize();
        _store.BackfillFlameCardBacks(players);
        string[] accounts = ["alice", "bravo", "charlie", "delta", "echo", "foxtrot", "other"];
        foreach (var account in accounts) players.Login(account);
        var qualifier = new Tournament
        {
            Id = swiss, Owner = "host", Champion = "alice", Status = "completed", ArchivedAt = Now,
            ConfiguredCutSize = 1, ConfiguredSwissRounds = 4,
            Entrants = accounts.Take(5).Select(x => new TournamentEntrant { Account = x, Status = "active" }).ToList()
        };
        // 每位选手依次取得 4、3、2、1、0 胜。
        for (var i = 0; i < 4; i++)
            qualifier.Rounds.Add(new TournamentRound
            {
                Tables = accounts.Take(5).Skip(i + 1).Select(other => new TournamentTable
                    { Player0 = accounts[i], Player1 = other, Outcome = "p0", Confirmed = true }).ToList()
            });
        static Tournament Final(string id, string account) => new()
        {
            Id = id, Owner = "HOST", Status = "completed", Champion = account,
            Rounds = [new TournamentRound { Stage = "cut", Tables = [
                new TournamentTable { Player0 = "other", Player1 = account, Outcome = "p1", Confirmed = true }
            ] }]
        };
        Tournament[] events = [qualifier, Final(cup1, "echo"), Final(cup2, "foxtrot")];
        var expected = $"{swiss}:HOST:ALICE\n{swiss}:HOST:BRAVO\n{swiss}:HOST:CHARLIE\n{swiss}:HOST:DELTA\n{cup1}:HOST:ECHO\n{cup2}:HOST:FOXTROT";
        var digest = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(expected)));
        Assert.Throws<InvalidOperationException>(() => TournamentStore.ResolveFlameAwards(events));
        var awards = TournamentStore.ResolveFlameAwards(events, digest);
        Assert.Equal(accounts.Take(6), awards.Select(a => a.Account));
        Assert.Equal(6, players.GrantFlameCardBacks(awards));
        Assert.Equal(0, players.GrantFlameCardBacks([(cup2, "ALICE"), .. awards]));
        foreach (var account in accounts.Take(6))
        {
            var snapshot = players.GetPlayerData(account);
            Assert.True(snapshot.OwnsFlameCardBack);
            Assert.Equal("classic", snapshot.VisibleCardBackId);
        }
        Assert.False(players.GetPlayerData("other").OwnsFlameCardBack);
        Assert.Throws<PlayerDataValidationException>(() => players.UpdateCardBack("other", "flame-fruit"));
        players.UpdateCardBack("alice", "flame-fruit");
        var restarted = new PlayerDataStore(path);
        restarted.Initialize();
        Assert.Equal(0, restarted.GrantFlameCardBacks(awards));
        Assert.Equal("flame-fruit", restarted.Login("ALICE").VisibleCardBackId);
        Assert.Equal("classic", restarted.UpdateCardBack("alice", "classic").Snapshot.VisibleCardBackId);
        Assert.Empty(restarted.GetCardBackGallery("alice"));
        events[1].Champion = "other";
        Assert.Throws<InvalidOperationException>(() => TournamentStore.ResolveFlameAwards(events, digest));
    }

    [Fact]
    public void 烧烧卡背名单中缺少账号则整批回滚()
    {
        var players = new PlayerDataStore(Path.Combine(_root, "players.db"));
        players.Initialize();
        players.Login("valid");
        Assert.Throws<PlayerDataValidationException>(() =>
            players.GrantFlameCardBacks([("cup", "valid"), ("cup", "missing")]));
        Assert.False(players.GetPlayerData("valid").OwnsFlameCardBack);
    }

    [Fact]
    public void 烧烧卡背选用后双方视角和观战可见且历史投稿仍为经典()
    {
        var state = TestScene.New().Build();
        state.Players[0].CardBackId = "flame-fruit";
        state.Players[1].CardBackId = "custom-77";
        foreach (var viewer in new[] { 0, 1, -1 })
        {
            var snapshot = JsonSerializer.SerializeToElement(StateSnapshotBuilder.Build(state, viewer));
            Assert.Equal("flame-fruit", snapshot.GetProperty(viewer == 1 ? "opponent" : "my").GetProperty("cardBackId").GetString());
            Assert.Equal("classic", snapshot.GetProperty(viewer == 1 ? "my" : "opponent").GetProperty("cardBackId").GetString());
        }
    }
}
