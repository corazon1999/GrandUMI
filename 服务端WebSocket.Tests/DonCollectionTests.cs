using System.Text.Json;
using GrandUMI.Game;
using GrandUMI.Game.Snapshot;
using GrandUMI.Persistence;
using Xunit;

namespace GrandUMI.Tests;

public sealed class DonCollectionTests
{
    [Fact]
    public void 绑定只改自己的卡组且编辑卡表不清除外观()
    {
        var root = Environment.GetEnvironmentVariable("GRANDUMI_TEST_TEMP_DIR") ?? AppContext.BaseDirectory;
        var path = Path.Combine(root, "don-collection-" + Guid.NewGuid().ToString("N"));
        try
        {
            var store = new PlayerDataStore(Path.Combine(path, "players.db"));
            store.Initialize();
            store.Login("don-a");
            store.Login("don-b");
            var deck = new StoredDeck
            {
                Name = "测试卡组", Leader = "OP15-001", Cards = Enumerable.Repeat("OP15-003", 50).ToArray(),
                SpriteMap = new() { ["OP15-003"] = "/selected.webp" },
            };
            store.SaveDeck("don-a", deck);
            Assert.Throws<PlayerDataValidationException>(() => store.BindDonLineup("don-b", deck.Name, "0123456789"));
            foreach (var bad in new[] { "1", "0000000000!", "a123456789", "１２３４５６７８９０", null })
                Assert.Throws<PlayerDataValidationException>(() => store.BindDonLineup("don-a", deck.Name, bad));
            var saved = store.BindDonLineup("don-a", deck.Name, "9876543210").Decks.Single();
            Assert.Equal("/selected.webp", saved.SpriteMap["OP15-003"]);
            Assert.Equal(deck.Cards, saved.Cards);
            Assert.Equal("9876543210", PlayerDataStore.ReadDonLineup(saved.SpriteMap));
            var edited = store.SaveDeck("don-a", deck with { SpriteMap = new() }).Decks.Single();
            Assert.Equal("9876543210", PlayerDataStore.ReadDonLineup(edited.SpriteMap));
            Assert.Empty(store.BindDonLineup("don-a", deck.Name, "").Decks.Single().SpriteMap);
        }
        finally
        {
            if (Directory.Exists(path)) Directory.Delete(path, recursive: true);
        }
    }

    [Fact]
    public void 双方观战与回放快照按初始位置跟随咚卡换区()
    {
        TestScene.New();
        const string deck = "OP15-001\nOP15-003";
        var game = new GameEngine("don-test", ("s0", "alice", deck), ("s1", "bob", "OP15-058\nOP15-003"),
            firstPlayer: 0, rngSeed: 12);
        var state = game.State;
        var p = state.Players[0];
        Assert.Equal(Enumerable.Range(0, 10), p.DonDeck.Select(d => d.ArtSlot));
        Assert.Equal(Enumerable.Range(0, 6), state.Players[1].DonDeck.Select(d => d.ArtSlot));
        Assert.Equal(JsonValueKind.Null, JsonSerializer.SerializeToElement(StateSnapshotBuilder.Build(state, 0))
            .GetProperty("my").GetProperty("donFaces").ValueKind);
        p.SpriteMap["DON!!"] = "/don/v1/0123456789";
        state.Players[1].SpriteMap["DON!!"] = "/don/v1/9876543210";
        p.CostArea.AddRange(p.DonDeck.Take(3));
        p.DonDeck.RemoveRange(0, 3);
        p.CostArea[0].State = DonState.Rest;
        p.CostArea[1].State = DonState.Active;
        p.CostArea[2].State = DonState.Attached;
        p.CostArea[2].AttachedToCardId = p.Leader.Id;
        var frames = StateSnapshotBuilder.BuildAll(state, includePlayer1Spectator: true);
        foreach (var (frame, side) in new[] { (frames.Player0, "my"), (frames.Player1, "opponent"),
            (frames.Spectator, "my"), (frames.SpectatorPlayer1!, "opponent") })
        {
            var snapshot = JsonSerializer.SerializeToElement(frame);
            var faces = snapshot.GetProperty(side).GetProperty("donFaces");
            Assert.Equal("3456789", faces.GetProperty("deck").GetString());
            Assert.Equal("0", faces.GetProperty("rest").GetString());
            Assert.Equal("1", faces.GetProperty("active").GetString());
            Assert.Equal("2", faces.GetProperty("attached").GetString());
            Assert.Equal("987654", snapshot.GetProperty(side == "my" ? "opponent" : "my")
                .GetProperty("donFaces").GetProperty("deck").GetString());
        }
        p.DonDeck.Insert(0, p.CostArea[1]);
        p.CostArea.RemoveAt(1);
        p.DonDeck[0].State = DonState.InDeck;
        Assert.Equal("13456789", JsonSerializer.SerializeToElement(StateSnapshotBuilder.Build(state, 0))
            .GetProperty("my").GetProperty("donFaces").GetProperty("deck").GetString());
    }
}
