using GrandUMI.Cards;
using GrandUMI.Effects;
using GrandUMI.Game;
using Xunit;

namespace GrandUMI.Tests;

public sealed class DecemberFeedbackRegressionTests
{
    private static CardInstance Card(string number) => new() { Info = CardDatabase.Get(number)! };

    [Theory]
    [InlineData(0)]
    [InlineData(1)]
    [InlineData(2)]
    public async Task 龙只转移选定的已赋予咚且保持活跃咚不动(int count)
    {
        var s = TestScene.New("OP07-001").MyCharacter("OP16-014").MyCharacter("OP09-056").MyActiveDon(1).Build();
        var me = s.Players[0];
        var target = me.Characters[1];
        var fromLeader = new DonCard { State = DonState.Attached, AttachedToCardId = me.Leader.Id };
        var fromAlly = new DonCard { State = DonState.Attached, AttachedToCardId = me.Characters[0].Id };
        me.CostArea.AddRange([fromLeader, fromAlly]);
        var p = new MockPromptService().QueueChoose(target.Id.ToString())
            .QueueChoose(new[] { fromLeader, fromAlly }.Take(count).Select(d => d.Id.ToString()).ToArray());
        await EffectRuntime.Resolve(s, 0, me.Leader, EffectTrigger.ActivatedMain, p);
        Assert.Equal(count, me.AttachedDonCount(target.Id));
        Assert.Equal(1, me.ActiveDonCount);
        Assert.Equal(count > 0, me.TurnOnceUsed.Count != 0);
        Assert.Equal(2, p.ChooseHistory.Last().choices.Count);
    }

    [Theory]
    [InlineData("OP18-079", 5)]
    [InlineData("OP18-060", 4)]
    public async Task 舞台减费须检查天龙人领袖(string leader, int cost)
    {
        var s = TestScene.New(leader).MyHandAdd("OP18-083").MyHandAdd("OP18-097")
            .MyDeckTop("OP18-083", "OP18-083", "OP18-083", "OP18-083").Build();
        var me = s.Players[0];
        await AtomicOps.PlayFromHandFree(s, 0, me.Hand[1]);
        await EffectRuntime.Resolve(s, 0, me.StageCard!, EffectTrigger.OnEnterField, new MockPromptService());
        Assert.Equal(cost, s.HandPlayCost(0, me.Hand[0]));
    }

    [Theory]
    [InlineData(true, 3000)]
    [InlineData(false, 0)]
    public async Task 反击弃牌后说明不选目标不会加攻(bool select, int power)
    {
        var s = TestScene.New("OP18-060").MyHandAdd("OP18-083").Build();
        var me = s.Players[0];
        var p = new MockPromptService().QueueChoose(me.Hand[0].Id.ToString());
        if (select) p.QueueChoose(me.Leader.Id.ToString());
        else p.QueueChooseEmpty();
        await EffectRuntime.Resolve(s, 0, Card("OP06-115"), EffectTrigger.EventCounter, p);
        Assert.Empty(me.Hand);
        var prompt = Assert.Single(p.ChooseHistory, x => x.kind == "OwnLeaderOrCharacter");
        Assert.Contains("不选则不加攻", prompt.text);
        Assert.Equal(power, me.Leader.PowerModThisBattle);
    }

    [Theory]
    [InlineData(1)]
    [InlineData(2)]
    public async Task 卡古触发马尔高自我替代后不能追踪复活的新角色(int count)
    {
        var s = TestScene.New("OP16-001", "OP18-079").Build();
        var me = s.Players[0];
        var target = Card("OP16-014");
        me.Characters.Add(target);
        if (count == 2) me.Characters.Add(Card("OP16-014"));
        var cost = Card("OP16-014");
        me.Hand.Add(cost);
        s.Players[1].Deck.Add(Card("OP18-099"));
        var prompts = new MockPromptService().QueueChoose(target.Id.ToString())
            .QueueConfirm(true).QueueConfirm(true).QueueChoose(cost.Id.ToString()).QueueConfirm(false);
        await EffectRuntime.Resolve(s, 1, Card("OP18-099"), EffectTrigger.OnLifeRevealTrigger, prompts);
        Assert.Contains(cost, me.Trash);
        Assert.Equal(2, prompts.ConfirmHistory.Count);
        Assert.Contains(target, me.Characters);
        Assert.Equal(count, me.Characters.Count);
        Assert.DoesNotContain(target, me.Deck);
        Assert.Empty(s.PreventLeaveCardIds);
    }

    [Theory]
    [InlineData(6, 0)]
    [InlineData(7, 1000)]
    public async Task 莉姆登场已结算的加攻不随来源离开而消失(int don, int bonus)
    {
        var s = TestScene.New("OP09-022").MyActiveDon(don).MyCharacter("EB03-037")
            .MyCharacter("EB03-037").MyCharacter("OP16-014").Build();
        var me = s.Players[0];
        var source = me.Characters[0];
        var ally = me.Characters[1];
        await EffectRuntime.Resolve(s, 0, source, EffectTrigger.OnEnterField, new MockPromptService());
        Assert.Equal(ally.Info.Power + bonus, s.CurrentPowerOf(0, ally));
        AtomicOps.BounceToHand(s, 0, source);
        Assert.Equal(me.Leader.Info.Power + bonus, s.CurrentPowerOf(0, me.Leader));
        Assert.Equal(ally.Info.Power + bonus, s.CurrentPowerOf(0, ally));
        Assert.Equal(8000, s.CurrentPowerOf(0, me.Characters[1]));
    }

    [Theory]
    [InlineData("EB01-061")]
    [InlineData("OP16-054")]
    [InlineData("OP16-036")]
    [InlineData("OP14-098")]
    public async Task 三哥可检索无十字公会特征的原巴洛克角色及事件(string number)
    {
        var s = TestScene.New().MyCharacter("OP09-056").Build();
        var me = s.Players[0];
        var target = Card(number);
        var sameName = Card("OP02-065");
        var other = Card("OP16-014");
        me.Deck.AddRange([target, sameName, other]);
        var prompts = new MockPromptService().QueueChoose(target.Id.ToString());
        await EffectRuntime.Resolve(s, 0, me.Characters[0], EffectTrigger.OnEnterField, prompts);
        Assert.Equal(target.Id.ToString(), Assert.Single(prompts.ChooseHistory.First().choices));
        Assert.Contains(target, me.Hand);
    }
}
