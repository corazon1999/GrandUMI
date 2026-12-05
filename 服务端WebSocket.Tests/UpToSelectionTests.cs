using System.Text.Json;
using GrandUMI.Game;
using GrandUMI.Game.Snapshot;
using Xunit;

namespace GrandUMI.Tests;

public class UpToSelectionTests
{
    [Theory]
    [InlineData(0, 1, false, "选择目标")]
    [InlineData(1, 1, false, "选择角色，赋予最多两张咚")]
    [InlineData(3, 3, true, "放回牌库顶")]
    [InlineData(0, 3, true, "可按默认顺序放回")]
    public async Task 牌效声明决定数量与顺序且只随选择方快照下发(int min, int max, bool ordered, string text)
    {
        _ = TestScene.New("ST01-001");
        var deck = string.Join('\n', new[] { "ST01-001" }.Concat(
            Enumerable.Range(0, 50).Select(i => $"ST01-{2 + i / 4:000}")));
        var engine = new GameEngine("prompt-rules", ("s0", "甲", deck), ("s1", "乙", deck), firstPlayer: 0);
        var ids = engine.State.Players[0].Deck.Take(3).Select(c => c.Id.ToString()).ToArray();
        var result = engine.Prompts.ChooseCards(0, "OwnHand", text, ids, min, max, ordered);
        var pending = Assert.IsType<PendingPrompt>(engine.State.PendingPrompt);
        JsonElement Snapshot(int viewer) => JsonSerializer.SerializeToElement(
            StateSnapshotBuilder.Build(engine.State, viewer)).GetProperty("pendingPrompt");
        var prompt = Snapshot(0);
        Assert.Equal(max, prompt.GetProperty("maxChoose").GetInt32());
        Assert.Equal(min, prompt.GetProperty("minChoose").GetInt32());
        Assert.Equal(min == 0, prompt.GetProperty("allowZero").GetBoolean());
        Assert.Equal(ordered, prompt.GetProperty("ordered").GetBoolean());
        Assert.Equal(JsonValueKind.Null, Snapshot(1).ValueKind);
        var answer = ids.Reverse().Take(min).ToArray();
        engine.Prompts.Resolve(pending.PromptId, answer);
        Assert.Equal(answer, await result);
    }
}
