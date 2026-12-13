using System.Text.Json;
using GrandUMI.Game.Snapshot;
using Xunit;

namespace GrandUMI.Tests;

public class LogCardReferenceTests
{
    [Fact]
    public void 批次跳过空日志并按顺序定位同号不同实例()
    {
        var state = TestScene.New().MyCharacter("OP05-007").MyCharacter("OP05-007").OppCharacter("OP05-007").Build();
        var mine = state.Players[0].Characters;
        var other = state.Players[1].Characters.Single();
        var queued = new ActionLogEvent[]
        {
            new("PlayCard", new { player = 0, cardNumber = mine[1].Info.Number, cardId = mine[1].Id }),
            new("UseEffect", new { source = mine[1].Id, suppressLog = true }),
            new("PassBlock", null),
            new("UseEffect", new { source = mine[0].Id }),
            new("AttachDon", new { player = 0, targetId = "leader" }),
            new("UndoAttachDon", new { player = 0, targetId = mine[1].Id }),
            new("DeclareBlocker", new { blocker = other.Id }),
        };
        var all = StateSnapshotBuilder.BuildAll(state, "Attack", new { attacker = mine[1].Id, targetId = other.Id }, queued);
        foreach (var view in new[] { all.Player0, all.Player1, all.Spectator })
        {
            var snapshot = JsonSerializer.SerializeToElement(view);
            var lines = snapshot.GetProperty("logLines");
            var refs = snapshot.GetProperty("logCardRefs").Deserialize<LogCardReference[][]>()!;
            Assert.Equal(7, lines.GetArrayLength());
            Assert.Equal(lines.GetArrayLength(), refs.Length);
            Assert.Equal(mine[1].Id, Assert.Single(refs[0]).Id);
            Assert.Empty(refs[1]);
            Assert.Equal(mine[0].Id, Assert.Single(refs[2]).Id);
            Assert.Equal(state.Players[0].Leader.Id, Assert.Single(refs[3]).Id);
            Assert.Equal(mine[1].Id, Assert.Single(refs[4]).Id);
            Assert.Equal(other.Id, Assert.Single(refs[5]).Id);
            Assert.Equal(new LogCardReference(0, mine[1].Id, "OP05-007"), refs[6][0]);
            Assert.Equal(new LogCardReference(1, other.Id, "OP05-007"), refs[6][1]);
        }
    }

    [Fact]
    public void 选择按视角跳过隐藏文字里的卡号且不泄露手牌或非公开目标()
    {
        var state = TestScene.New().MyCharacter("OP05-007").MyHandAdd("OP05-007").OppCharacter("OP05-007").Build();
        var source = state.Players[0].Characters.Single();
        var hand = state.Players[0].Hand.Single();
        var target = state.Players[1].Characters.Single();
        foreach (bool restricted in new[] { false, true })
        {
            var queued = new ActionLogEvent("PromptResolved", new
            {
                player = 0, sourceNumber = source.Info.Number, sourceId = source.Id,
                text = "确认 OP05-007", textVisibility = "restricted", publicText = "确认",
                labels = new[] { "OP05-007 目标", "OP05-007 另一张" },
                fieldIds = new Dictionary<int, Guid> { [0] = target.Id, [1] = hand.Id },
                detailVisibility = restricted ? "restricted" : "public",
            });
            foreach (int viewer in new[] { 0, 1, -1 })
            {
                var view = StateSnapshotBuilder.Build(state, viewer, queuedLogEvents: new[] { queued });
                var data = JsonSerializer.SerializeToElement(view).GetProperty("logCardRefs")[0];
                var refs = data.Deserialize<LogCardReference[]>()!;
                Assert.DoesNotContain(hand.Id.ToString(), data.GetRawText());
                Assert.Equal(new LogCardReference(0, source.Id, "OP05-007"), refs[0]);
                if (restricted && viewer != 0) Assert.Single(refs);
                else Assert.Equal(new LogCardReference(viewer == 0 ? 2 : 1, target.Id, "OP05-007"), refs[1]);
            }
        }
    }

    [Fact]
    public void 离场和卡号不符时不回退到同号卡()
    {
        var state = TestScene.New().MyCharacter("OP05-007").MyCharacter("OP05-007").Build();
        var field = state.Players[0].Characters;
        var left = field[0];
        field.RemoveAt(0);
        var queued = new ActionLogEvent[]
        {
            new("PlayCard", new { cardNumber = left.Info.Number, cardId = left.Id }),
            new("PlayCard", new { cardNumber = "OP05-008", cardId = field[0].Id }),
            new("RevealCards", new { cardNumbers = new[] { left.Info.Number } }),
        };
        var snapshot = StateSnapshotBuilder.Build(state, 1, queuedLogEvents: queued);
        var references = JsonSerializer.SerializeToElement(snapshot).GetProperty("logCardRefs");
        Assert.All(references.EnumerateArray(), line => Assert.Empty(line.EnumerateArray()));
    }
}
