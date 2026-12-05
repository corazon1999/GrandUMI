using GrandUMI.Effects.Rules;
using GrandUMI.Game;
using GrandUMI.Game.Validation;
using Xunit;

namespace GrandUMI.Tests;

public sealed class MatchEnvironmentTests
{
    [Fact]
    public void 卡池只影响所选队列且发布结果可重启读取()
    {
        TestScene.New();
        var root = System.Environment.GetEnvironmentVariable("GRANDUMI_TEST_TEMP_ROOT")
            ?? throw new InvalidOperationException("请设置隔离测试目录。");
        var path = Path.Combine(root, $"match-environment-{Guid.NewGuid():N}.json");
        var rules = CardRulesetManager.Current;
        try
        {
            var store = new MatchEnvironmentStore(path);
            Assert.All(store.Current.Queues.Values, environment => Assert.Empty(environment.AllowedSets));
            Assert.Null(store.Current.For(MatchKind.Hex));
            Assert.Null(store.Current.For(MatchKind.RoomCode));
            var update = MatchEnvironmentStore.Validate(" 周末排位 ", ["op15", "OP15"], ["op15-002"], rules);
            store.Publish("ranked", update);

            var restored = new MatchEnvironmentStore(path).Current;
            var ranked = restored.For(MatchKind.Ranked)!;
            Assert.Equal(1, restored.Revision);
            Assert.Equal("周末排位", ranked.Name);
            Assert.Equal(["OP15"], ranked.AllowedSets);
            Assert.Null(ranked.RejectDeck("OP15-001\r\n", rules));
            Assert.Contains("禁用 OP15-002", ranked.RejectDeck("OP15-001\nOP15-002", rules));
            Assert.Contains("未开放 OP18", ranked.RejectDeck("OP15-001\nOP18-001", rules));
            Assert.Null(restored.For(MatchKind.CasualStandard)!.RejectDeck("OP15-001\nOP15-002", rules));
            Assert.Null(restored.For(MatchKind.RankedWild)!.RejectDeck("OP15-001\nOP15-002", rules));
        }
        finally { File.Delete(path); }
    }

    [Fact]
    public void 拒绝未知卡集和禁卡编号()
    {
        TestScene.New();
        var rules = CardRulesetManager.Current;
        Assert.Throws<ArgumentException>(() => MatchEnvironmentStore.Validate("测试环境", ["不存在"], [], rules));
        Assert.Throws<ArgumentException>(() => MatchEnvironmentStore.Validate("测试环境", [], ["UNKNOWN"], rules));
    }
}
