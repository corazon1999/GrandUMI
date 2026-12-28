using GrandUMI.Cards;
using GrandUMI.Effects;
using GrandUMI.Game;
using GrandUMI.Game.PhaseFlow;
using Xunit;

namespace GrandUMI.Tests;

public sealed class EB06IsshoMoriaTests
{
    private static CardInstance Card(string n) => new() { Info = CardDatabase.Get(n)! };
    private static string Id(CardInstance c) => c.Id.ToString();
    private static Task Enter(GameState state, CardInstance card, MockPromptService prompts) =>
        EffectRuntime.Resolve(state, 0, card, EffectTrigger.OnEnterField, prompts);

    [Fact]
    public async Task 一生计入赋予与休息咚且加费只作用于我方场上海军()
    {
        var s = TestScene.New().MyCharacter("EB06-031").MyCharacter("EB06-004").MyHandAdd("EB06-031")
            .OppCharacter("EB06-031").MyActiveDon(1).OppActiveDon(1).Build();
        var me = s.Players[0];
        var card = me.Characters[0];
        me.CostArea[0].State = DonState.Rest;
        s.Players[1].CostArea[0].State = DonState.Attached;
        s.Players[1].CostArea[0].AttachedToCardId = s.Players[1].Leader.Id;
        await Enter(s, card, new MockPromptService().QueueChooseEmpty());
        Assert.Single(me.CostArea);
        Assert.Equal(10, s.CurrentCostOf(0, card));
        Assert.Equal(1, s.CurrentCostOf(0, me.Characters[1]));
        Assert.Equal(7, s.CurrentCostOf(0, me.Hand[0]));
        Assert.Equal(7, s.CurrentCostOf(1, s.Players[1].Characters[0]));
        me.CostArea.Add(new DonCard { State = DonState.Active });
        Assert.Equal(7, s.CurrentCostOf(0, card));
        me.CostArea.Clear();
        var navy = Card("EB06-006");
        me.Characters.Add(navy);
        Assert.Equal(8, s.CurrentCostOf(0, navy));
        me.Characters.Remove(card);
        Assert.Equal(5, s.CurrentCostOf(0, navy));
    }

    [Fact]
    public async Task 一生支付后只冻结当前费用至多九的休息角色且只跳过一次重置()
    {
        var s = TestScene.New().MyCharacter("EB06-031").MyActiveDon(1)
            .OppCharacter("EB06-043").OppCharacter("EB06-031").OppCharacter("EB06-043").OppCharacter("EB06-006").Build();
        var me = s.Players[0];
        var chars = s.Players[1].Characters;
        for (int i = 0; i < 3; i++) chars[i].IsTapped = true;
        chars[2].CostModThisTurn = 1;
        var p = new MockPromptService().QueueChoose(me.CostArea[0].Id.ToString()).QueueChoose(Id(chars[0]), Id(chars[1]));
        await Enter(s, me.Characters[0], p);
        Assert.Empty(me.CostArea);
        Assert.Equal(10, s.CurrentCostOf(0, me.Characters[0]));
        Assert.Equal([Id(chars[0]), Id(chars[1])], p.ChooseHistory.Last().choices);
        Assert.Equal(2, p.ChooseHistory.Last().max);
        s.CurrentTurnPlayer = 1;
        TurnEngine.EnterResetPhase(s);
        Assert.Equal([true, true, false, false], chars.Select(c => c.IsTapped));
        TurnEngine.EnterResetPhase(s);
        Assert.All(chars, c => Assert.False(c.IsTapped));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task 一生不能支付或取消时不冻结(bool canPay)
    {
        var s = TestScene.New().MyCharacter("EB06-031").MyActiveDon(canPay ? 1 : 0).OppCharacter("EB06-004").Build();
        var target = s.Players[1].Characters[0];
        target.IsTapped = true;
        var p = new MockPromptService().QueueChooseEmpty();
        await Enter(s, s.Players[0].Characters[0], p);
        Assert.False(target.CannotActivateNextReset);
        Assert.DoesNotContain(p.ChooseHistory, h => h.kind == "OppCharacter");
        Assert.Equal(canPay ? 1 : 0, s.Players[0].CostArea.Count);
    }

    [Fact]
    public async Task 莫利亚非本团领袖也加费且可叠加与被无效()
    {
        var s = TestScene.New("EB06-001").MyCharacter("EB06-043").MyCharacter("EB06-043")
            .MyCharacter("EB06-004").OppCharacter("EB06-004").MyHandAdd("EB06-004").Build();
        var me = s.Players[0];
        me.Trash.Add(Card("OP06-085"));
        var p = new MockPromptService();
        foreach (var card in me.Characters.Take(2)) await Enter(s, card, p);
        Assert.Empty(p.ChooseHistory);
        Assert.Equal(17, s.CurrentCostOf(0, me.Characters[0]));
        Assert.Equal(9, s.CurrentCostOf(0, me.Characters[2]));
        Assert.Equal(1, s.CurrentCostOf(0, me.Hand[0]));
        Assert.Equal(1, s.CurrentCostOf(1, s.Players[1].Characters[0]));
        me.Characters[0].IsEffectsNullified = true;
        Assert.Equal(5, s.CurrentCostOf(0, me.Characters[2]));
        me.Characters.RemoveAt(1);
        Assert.Equal(1, s.CurrentCostOf(0, me.Characters[1]));
    }

    [Theory]
    [InlineData(0)]
    [InlineData(1)]
    [InlineData(2)]
    [InlineData(3)]
    public async Task 莫利亚最多登场三张不同名的本团低费角色且以休息状态登场(int count)
    {
        var s = TestScene.New("OP06-080").MyCharacter("EB06-043").Build();
        var me = s.Players[0];
        var options = new[] { Card("OP06-085"), Card("OP06-087"), Card("OP06-083"), Card("OP06-084") };
        var duplicate = Card("OP06-085");
        me.Trash.AddRange([..options, duplicate, Card("OP06-086"), Card("OP06-098"), Card("OP06-095"), Card("EB06-004")]);
        var p = new MockPromptService();
        foreach (var c in options.Take(count)) p.QueueChoose(Id(c));
        p.QueueChooseEmpty();
        await Enter(s, me.Characters[0], p);
        Assert.Equal(Math.Min(count + 1, 3), p.ChooseHistory.Count);
        Assert.Equal(options.Select(Id).Append(Id(duplicate)), p.ChooseHistory[0].choices);
        if (count > 0) Assert.DoesNotContain(Id(duplicate), p.ChooseHistory[1].choices);
        Assert.Equal(options.Take(count), me.Characters.Skip(1));
        Assert.All(me.Characters.Skip(1), c =>
        {
            Assert.True(c.IsTapped);
            Assert.Equal(c.Info.Cost + 4, s.CurrentCostOf(0, c));
        });
        Assert.Equal(9 - count, me.Trash.Count);
    }

    [Fact]
    public async Task 莫利亚满场先选完目标再替换()
    {
        var s = TestScene.New("OP06-080").MyCharacter("EB06-043").MyCharacter("OP06-084")
            .MyCharacter("EB06-004").MyCharacter("EB06-004").MyCharacter("EB06-004").Build();
        var me = s.Players[0];
        var old = me.Characters[1];
        var first = Card("OP06-085");
        var second = Card("OP06-087");
        me.Trash.AddRange([first, second]);
        var p = new MockPromptService().QueueChoose(Id(first)).QueueChoose(Id(second))
            .QueueChoose(Id(old), Id(me.Characters[2]));
        await Enter(s, me.Characters[0], p);
        Assert.Equal(5, me.Characters.Count);
        var overflow = Assert.Single(p.ChooseHistory, h => h.kind == "OverflowTrash");
        Assert.Equal((2, 2), (overflow.min, overflow.max));
        Assert.DoesNotContain(Id(first), overflow.choices);
        Assert.DoesNotContain(Id(second), overflow.choices);
        Assert.Contains(old, me.Trash);
        Assert.Contains(first, me.Characters);
        Assert.Contains(second, me.Characters);
        Assert.All(p.ChooseHistory.Take(2), h => Assert.Equal("OwnTrashCharacter", h.kind));
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task 莫利亚排除本回合禁止登场的角色且不误弃场上角色(bool all)
    {
        var s = TestScene.New("OP06-080").MyCharacter("EB06-043").Build();
        var me = s.Players[0];
        var low = Card("OP06-085");
        me.Trash.AddRange([low, Card("OP06-083")]);
        if (all) s.NoPlayCharacterThisTurn.Add(0);
        else s.NoPlayCharacterOriginalCostGteThisTurn[0] = 4;
        var p = new MockPromptService().QueueChoose(Id(low));
        await Enter(s, me.Characters[0], p);
        if (all) Assert.Empty(p.ChooseHistory);
        else Assert.Equal([Id(low)], Assert.Single(p.ChooseHistory).choices);
        Assert.Equal(all ? 1 : 2, me.Characters.Count);
        Assert.Equal(13, s.CurrentCostOf(0, me.Characters[0]));
    }

    [Fact]
    public async Task 莫利亚同批登场角色可选择触发顺序()
    {
        var s = TestScene.New("OP06-080").MyCharacter("EB06-043").Build();
        var me = s.Players[0];
        var first = Card("OP06-081");
        var second = Card("OP06-082");
        me.Trash.AddRange([first, second]);
        me.Deck.AddRange([Card("EB06-004"), Card("EB06-006"), Card("EB06-031")]);
        var p = new MockPromptService().QueueChoose(Id(first)).QueueChoose(Id(second)).QueueChoose(Id(second));
        await Enter(s, me.Characters[0], p);
        var order = Assert.Single(p.ChooseHistory, h => h.kind == "EffectOrder");
        Assert.Equal([Id(first), Id(second)], order.choices);
        Assert.True(first.IsTapped && second.IsTapped);
    }
}
