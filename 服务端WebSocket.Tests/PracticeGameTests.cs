using System.Text.Json;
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
        var leader = CardDatabase.Get("OP15-001")!;
        var cards = CardDatabase.GetBySet("OP15")
            .Where(card => card.Kind != CardKind.Leader && card.SharesColorWith(leader))
            .SelectMany(card => Enumerable.Repeat(card.Number, 4))
            .Take(50);
        var deck = string.Join('\n', cards.Prepend(leader.Number));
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
}
