using System.Text.Json;
using System.Text.Json.Nodes;
using GrandUMI.Effects.Rules;
using GrandUMI.Game;
using Xunit;

namespace GrandUMI.Tests;

[Collection("匹配身份隔离")]
public sealed class PracticeHistoryTests
{
    private static readonly JsonElement Keep = JsonSerializer.SerializeToElement(new { redraw = false });
    private static readonly JsonElement Redraw = JsonSerializer.SerializeToElement(new { redraw = true });
    private static readonly JsonElement Empty = JsonSerializer.SerializeToElement(new { });

    private static async Task<PracticeGame> Open(IEnumerable<string>? preset = null)
    {
        TestScene.New();
        var cards = preset ?? Enumerable.Range(2, 13).SelectMany(id => Enumerable.Repeat($"ST01-{id:000}", 4)).Take(50);
        var deck = string.Join('\n', cards.Prepend("ST01-001"));
        var game = new PracticeGame(deck, deck, 0, CardRulesetManager.Current);
        await game.StartAsync();
        return game;
    }

    private static int Revision(JsonObject snapshot) => (int)snapshot["practice"]!["revision"]!;
    private static JsonNode Tree(JsonObject snapshot) => snapshot["practice"]!["tree"]!;
    private static int Id(JsonObject snapshot) => (int)Tree(snapshot)["current"]!;

    private static async Task<JsonObject> Act(PracticeGame game, JsonObject state, string action, JsonElement data)
    {
        Assert.Null(await game.ApplyAsync(Revision(state), action, data));
        var snapshot = game.Snapshot();
        Assert.True(Revision(snapshot) > Revision(state));
        return snapshot;
    }

    private static async Task<JsonObject> Jump(PracticeGame game, JsonObject current, JsonObject target)
    {
        await game.ControlAsync(Revision(current), "switchNode", Id(target));
        var restored = game.Snapshot();
        Assert.Equal(Id(target), Id(restored));
        Assert.Equal((int)target["practice"]!["seat"]!, game.Seat);
        Assert.True(JsonNode.DeepEquals(target["my"]!["handCardIds"], restored["my"]!["handCardIds"]));
        Assert.Equal((bool)target["isGameOver"]!, (bool)restored["isGameOver"]!);
        return restored;
    }

    [Fact]
    public async Task 相同步数的分支可以从终局切回并各自继续且按步数只回溯当前祖先()
    {
        var game = await Open();
        try
        {
            var root = game.Snapshot();
            var left = await Act(game, root, "Mulligan", Keep);
            var leftPlay = await Act(game, left, "Mulligan", Keep);
            var ended = await Act(game, leftPlay, "Surrender", Empty);
            var right = await Act(game, await Jump(game, ended, root), "Mulligan", Redraw);
            var rightPlay = await Act(game, right, "Mulligan", Keep);
            Assert.Equal((int)leftPlay["practice"]!["step"]!, (int)rightPlay["practice"]!["step"]!);
            Assert.NotEqual(Id(leftPlay), Id(rightPlay));
            var continued = await Act(game, await Jump(game, rightPlay, leftPlay), "EndTurn", Empty);
            Assert.Equal(2, (int)continued["turnCount"]!);
            await game.ControlAsync(Revision(continued), "rewind", 1);
            var ancestor = game.Snapshot();
            Assert.Equal(Id(left), Id(ancestor));

            var other = await Act(game, await Jump(game, ancestor, rightPlay), "AttachDon",
                JsonSerializer.SerializeToElement(new { targetId = "leader", count = 1 }));
            var reopened = await Jump(game, other, ended);
            var attached = await Jump(game, reopened, other);
            Assert.Equal(0, (int)attached["my"]!["costActive"]!);
            var nodes = Tree(attached)["nodes"]!.AsArray();
            Assert.Equal(8, nodes.Count);
            Assert.True((bool)nodes[Id(ended)]!["terminal"]!);
            Assert.Equal(Id(leftPlay), (int)nodes[Id(continued)]!["parent"]!);
            Assert.Equal(Id(rightPlay), (int)nodes[Id(other)]!["parent"]!);
            Assert.Equal("更换起手", (string?)nodes[Id(right)]!["label"]);
            Assert.DoesNotContain("targetId", Tree(attached).ToJsonString());
            Assert.DoesNotContain("handCardIds", Tree(attached).ToJsonString());

            // 同一父节点重复同一个操作，复用原节点并保留它的子树。
            var reused = await Act(game, await Jump(game, attached, root), "Mulligan", Keep);
            Assert.Equal(Id(left), Id(reused));
            Assert.Equal(nodes.Count, Tree(reused)["nodes"]!.AsArray().Count);
        }
        finally { game.Close(); }
    }

    [Fact]
    public async Task 回到启动效果选择前可改选目标且响应请求号不会生成额外分支()
    {
        // 固定抽到可登场的 1 费角色，排除洗牌对本测试的影响。
        var game = await Open(Enumerable.Repeat("ST01-003", 50));
        try
        {
            var first = await Act(game, game.Snapshot(), "Mulligan", Keep);
            var opened = await Act(game, first, "Mulligan", Keep);
            var played = await Act(game, opened, "PlayCard", JsonSerializer.SerializeToElement(new { handIndex = 0 }));
            var sourceId = (string)played["my"]!["leaderId"]!;
            var prompt = await Act(game, played, "UseEffect", JsonSerializer.SerializeToElement(new { sourceId }));
            var promptId = (string)prompt["pendingPrompt"]!["promptId"]!;
            var choices = prompt["pendingPrompt"]!["validChoices"]!.AsArray();
            var characterId = choices.Select(item => (string)item!).Single(id => id != sourceId);
            JsonElement Answer(string target, int revision) => JsonSerializer.SerializeToElement(new
            {
                promptId, chosen = new[] { target }, requestId = $"请求-{revision}", practiceRevision = revision,
            });
            var leader = await Act(game, prompt, "PromptResponse", Answer(sourceId, Revision(prompt)));
            Assert.Equal(1, (int)leader["my"]!["leaderAttachedDon"]!);
            var restored = await Jump(game, leader, prompt);
            Assert.True(JsonNode.DeepEquals(choices, restored["pendingPrompt"]!["validChoices"]));
            var character = await Act(game, restored, "PromptResponse", Answer(characterId, Revision(restored)));
            Assert.Equal(0, (int)character["my"]!["leaderAttachedDon"]!);
            Assert.NotEqual(Id(leader), Id(character));
            var replayed = await Jump(game, character, leader);
            Assert.Equal(1, (int)replayed["my"]!["leaderAttachedDon"]!);
            restored = await Jump(game, replayed, prompt);
            var repeat = await Act(game, restored, "PromptResponse", Answer(sourceId, Revision(restored)));
            Assert.Equal(Id(leader), Id(repeat));
        }
        finally { game.Close(); }
    }

    [Fact]
    public async Task 拒绝过期控制和越界跳转且失败动作不占用节点()
    {
        var game = await Open();
        try
        {
            var root = game.Snapshot();
            var current = await Act(game, root, "Mulligan", Keep);
            foreach (var op in new[] { "seat", "rewind", "switchNode" })
                await Assert.ThrowsAsync<ArgumentException>(() => game.ControlAsync(Revision(root), op, 0));
            await Assert.ThrowsAsync<ArgumentException>(() => game.ControlAsync(Revision(current), "switchNode", 2));
            await Assert.ThrowsAsync<ArgumentException>(() => game.ControlAsync(Revision(current), "switchNode", -1));
            await Assert.ThrowsAsync<ArgumentException>(() => game.ControlAsync(Revision(current), "rewind", 2));
            Assert.NotNull(await game.ApplyAsync(Revision(root), "Mulligan", Keep));
            Assert.NotNull(await game.ApplyAsync(Revision(current), "EndTurn", Empty));
            var oversized = JsonSerializer.SerializeToElement(new { redraw = true, note = new string('a', PracticeHistory.MaxActionBytes) });
            Assert.NotNull(await game.ApplyAsync(Revision(current), "Mulligan", oversized));
            Assert.Equal(1, game.Seat);
            var same = game.Snapshot();
            Assert.True(JsonNode.DeepEquals(Tree(current), Tree(same)));
            Assert.False((bool)same["mulliganBothDone"]!);
            Assert.True((bool)(await Act(game, same, "Mulligan", Keep))["mulliganBothDone"]!);
        }
        finally { game.Close(); }
    }

    [Theory]
    [InlineData(0)]
    [InlineData(16000)]
    public void 树容量与动作字节上限独立生效且超限不清理历史(int length)
    {
        var state = TestScene.New().Build();
        var history = new PracticeHistory();
        var payload = JsonSerializer.SerializeToElement(new { note = new string('a', length) });
        var count = Math.Min(PracticeHistory.MaxNodes - 1, PracticeHistory.MaxHistoryBytes / payload.GetRawText().Length);
        for (var i = 0; i < count; i++)
        {
            Assert.Null(history.Prepare(state, 0, "EndTurn", payload, out var target));
            history.Select(target!, 1, false);
        }
        Assert.Contains("上限", history.Prepare(state, 1, "EndTurn", payload, out _));
        Assert.Equal(count, history.Current.Step);
        Assert.Equal(count, history.Current.Path().Count());
        Assert.Equal(count + 1, history.Snapshot()["nodes"]!.AsArray().Count);
        history.Select(history.Lookup(0), 0, false);
        Assert.Null(history.Prepare(state, 0, "EndTurn", payload, out var reused));
        Assert.Equal(1, reused!.Id);
        Assert.Equal(count, history.Lookup(count).Step);
    }
}
