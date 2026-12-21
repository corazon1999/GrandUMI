using System.Text.Json;
using System.Text.Json.Nodes;
using GrandUMI.Cards;
using GrandUMI.Effects.Rules;
using GrandUMI.Game;
using Xunit;

namespace GrandUMI.Tests;

[Collection("匹配身份隔离")]
public sealed class PracticeGameTests
{
    [Fact]
    public async Task 一人操作双方并能回到终局前或任意旧步骤继续练习()
    {
        TestScene.New();
        var deck = BuildDeck();
        var practice = new PracticeGame(deck, deck, firstSeat: 0, CardRulesetManager.Current);
        var keep = JsonSerializer.SerializeToElement(new { redraw = false });
        try
        {
            await practice.StartAsync();
            var first = practice.Snapshot();
            var firstHand = first["my"]?["handCardIds"]?.ToJsonString();
            Assert.NotNull(firstHand);
            Assert.Equal(0, (int)first["practice"]!["step"]!);
            Assert.Null(await practice.ApplyAsync((int)first["tick"]!, "Mulligan", keep));

            practice.SelectSeat(1);
            var second = practice.Snapshot();
            Assert.Equal(1, (int)second["practice"]!["seat"]!);
            Assert.Null(await practice.ApplyAsync((int)second["tick"]!, "Mulligan", keep));
            var opened = practice.Snapshot();
            Assert.True((bool)opened["mulliganBothDone"]!);
            Assert.Null(await practice.ApplyAsync((int)opened["tick"]!, "Surrender", JsonSerializer.SerializeToElement(new { })));
            var ended = practice.Snapshot();
            Assert.True((bool)ended["isGameOver"]!);

            await practice.RewindAsync(1);
            var rewound = practice.Snapshot();
            Assert.True((int)rewound["tick"]! > (int)ended["tick"]!);
            Assert.False((bool)rewound["isGameOver"]!);
            Assert.False((bool)rewound["mulliganBothDone"]!);
            Assert.NotNull(await practice.ApplyAsync((int)ended["tick"]!, "Mulligan", keep));
            Assert.Null(await practice.ApplyAsync((int)rewound["tick"]!, "Mulligan", keep));

            await practice.RewindAsync(0);
            practice.SelectSeat(0);
            var reset = practice.Snapshot();
            Assert.Equal(firstHand, reset["my"]?["handCardIds"]?.ToJsonString());
            Assert.Equal(0, (int)reset["practice"]!["step"]!);
            Assert.Null(await practice.ApplyAsync((int)reset["tick"]!, "Mulligan", keep));
        }
        finally
        {
            practice.Close();
        }
    }

    [Fact]
    public async Task 掷骰和双方调度后自动交棒并按回合增加活跃咚()
    {
        TestScene.New();
        var deck = BuildDeck();
        var practice = new PracticeGame(deck, deck, firstSeat: -1, CardRulesetManager.Current);
        try
        {
            await practice.StartAsync();
            var dice = practice.Snapshot();
            var winningSeat = practice.Seat;
            var rolls = dice["startingDiceRolls"]!.AsArray();
            Assert.NotEmpty(rolls);
            Assert.True((int)rolls[^1]!["my"]! > (int)rolls[^1]!["opponent"]!);
            Assert.False((bool)dice["firstPlayerChosen"]!);
            Assert.True((bool)dice["canChooseFirstPlayer"]!);
            Assert.Null(dice["startingPlayerChoiceDeadlineUtc"]);
            Assert.Empty(dice["my"]!["handCardIds"]!.AsArray());

            var chooseSecond = JsonSerializer.SerializeToElement(new { goFirst = false });
            practice.SelectSeat(1 - winningSeat);
            Assert.NotNull(await practice.ApplyAsync((int)practice.Snapshot()["tick"]!, "ChooseFirstPlayer", chooseSecond));
            practice.SelectSeat(winningSeat);
            Assert.Null(await practice.ApplyAsync((int)practice.Snapshot()["tick"]!, "ChooseFirstPlayer", chooseSecond));

            var mulligan = practice.Snapshot();
            var firstMulliganSeat = practice.Seat;
            Assert.Equal(1 - winningSeat, (int)mulligan["firstPlayer"]!);
            Assert.Equal("Mulligan", (string?)mulligan["openingStage"]);
            Assert.Equal(0, (int)mulligan["my"]!["lifeCount"]!);
            Assert.Null(mulligan["mulliganDeadlineUtc"]);
            Assert.Equal(5, mulligan["my"]!["handCardIds"]!.AsArray().Count);
            Assert.Null(await practice.ApplyAsync((int)mulligan["tick"]!, "Mulligan", JsonSerializer.SerializeToElement(new { redraw = true })));

            var secondMulligan = practice.Snapshot();
            Assert.Equal(1 - firstMulliganSeat, practice.Seat);
            Assert.Equal(5, secondMulligan["my"]!["handCardIds"]!.AsArray().Count);
            Assert.True((bool)secondMulligan["opponent"]!["mulliganDone"]!);
            Assert.Equal(0, (int)secondMulligan["opponent"]!["lifeCount"]!);
            Assert.False((bool)secondMulligan["opponent"]!["hasReDraw"]!);
            Assert.Null(await practice.ApplyAsync((int)secondMulligan["tick"]!, "Mulligan", JsonSerializer.SerializeToElement(new { redraw = false })));

            var endTurn = JsonSerializer.SerializeToElement(new { });
            for (var turn = 1; turn <= 12; turn++)
            {
                var board = practice.Snapshot();
                Assert.Equal("Playing", (string?)board["openingStage"]);
                if (turn == 1) Assert.True((int)board["my"]!["lifeCount"]! > 0);
                Assert.True((bool)board["mulliganBothDone"]!);
                Assert.True((bool)board["currentTurn"]!);
                Assert.Equal(turn, (int)board["turnCount"]!);
                Assert.Equal(Math.Min(turn, 10), (int)board["my"]!["costActive"]!);
                Assert.Equal(Math.Min(turn - 1, 10), (int)board["opponent"]!["costActive"]!);
                Assert.Null(await practice.ApplyAsync((int)board["tick"]!, "EndTurn", endTurn));
            }

            await practice.RewindAsync(0);
            var reset = practice.Snapshot();
            Assert.Equal(winningSeat, practice.Seat);
            Assert.True((bool)reset["canChooseFirstPlayer"]!);
            Assert.True(JsonNode.DeepEquals(rolls, reset["startingDiceRolls"]));
        }
        finally
        {
            practice.Close();
        }
    }

    [Fact]
    public async Task 私有练习存档可重建并从原步骤分叉且分享不含对局身份()
    {
        TestScene.New();
        var root = Environment.GetEnvironmentVariable("GRANDUMI_TEST_TEMP_ROOT")
            ?? throw new InvalidOperationException("练习存档测试需要设置 GRANDUMI_TEST_TEMP_ROOT。");
        var file = Path.Combine(root, $"study-{Guid.NewGuid():N}.db");
        var deck = BuildDeck();
        var rules = CardRulesetManager.Current;
        var game = new PracticeGame(deck, deck, 0, rules);
        PracticeGame? resumed = null;
        try
        {
            var store = new StudyStore(file);
            await game.StartAsync();
            var first = game.Snapshot();
            Assert.Null(await game.ApplyAsync((int)first["tick"]!, "Mulligan", JsonSerializer.SerializeToElement(new { redraw = false })));
            var snapshot = game.Snapshot();
            Assert.Throws<ArgumentException>(() => game.Save((int)first["tick"]!));
            store.Save("私有账号",game.Save((int)snapshot["tick"]!));
            Assert.Throws<ArgumentException>(() => store.Load("陌生人"));
            var saved = store.Load("私有账号");
            Assert.Throws<ArgumentException>(() => PracticeGame.FromArchive(saved with { Rules = "旧" },rules));
            var corrupt = PracticeGame.FromArchive(saved,rules);
            try
            {
                await Assert.ThrowsAsync<InvalidOperationException>(() => corrupt.RestoreAsync(saved with { Position = "无效" }));
            }
            finally { corrupt.Close(); }
            resumed = PracticeGame.FromArchive(saved,rules);
            await resumed.RestoreAsync(saved);
            var restored = resumed.Snapshot();
            Assert.Equal(1,(int)restored["practice"]!["step"]!);
            Assert.True(JsonNode.DeepEquals(snapshot["my"]!["handCardNumbers"],restored["my"]!["handCardNumbers"]));
            await resumed.RewindAsync(0);
            Assert.Equal(1,(int)game.Snapshot()["practice"]!["step"]!);
            Assert.Throws<ArgumentException>(() => store.Publish("私有账号",5000,8000,8000));
            Assert.Throws<ArgumentException>(() => store.Publish("私有账号",5000,2000000000,2000000000));
            var id = store.Publish("私有账号",5000,6000,7000);
            Assert.DoesNotContain("私有账号",JsonSerializer.Serialize(store.Read(id)));
            store.Withdraw("陌生人",id);
            store.Solved("访客",id);
            store.Solved("访客",id);
            Assert.Equal(1,store.List("私有账号").Single().answers);
            Assert.Empty(store.List("访客"));
            store.Withdraw("私有账号",id);
            Assert.Null(store.Read(id));
            for (var i = 0; i < 20; i++) store.Publish("私有账号", 5000,5000,5000);
            Assert.Single(store.List("私有账号").Select(row => row.author).Distinct());
            Assert.Throws<ArgumentException>(() => store.Publish("私有账号", 5000,5000,5000));
        }
        finally
        {
            game.Close();
            resumed?.Close();
            File.Delete(file);
        }
    }

    private static string BuildDeck()
    {
        var leader = CardDatabase.Get("OP15-001")!;
        var cards = CardDatabase.GetBySet("OP15")
            .Where(card => card.Kind != CardKind.Leader && card.SharesColorWith(leader))
            .SelectMany(card => Enumerable.Repeat(card.Number, 4))
            .Take(50);
        return string.Join('\n', cards.Prepend(leader.Number));
    }
}
