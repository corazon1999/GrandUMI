using GrandUMI.Cards;
using GrandUMI.Effects;
using GrandUMI.Game;
using Xunit;

namespace GrandUMI.Tests;

public sealed class EB06December21Tests
{
    private static CardInstance Card(string n) => new() { Info = CardDatabase.Get(n)! };
    private static Task Run(GameState state, CardInstance source, MockPromptService prompts,
        EffectTrigger trigger = EffectTrigger.OnEnterField)
        => EffectRuntime.Resolve(state, 0, source, trigger, prompts);

    [Fact]
    public async Task 山智只在手牌按原本力量减费_登场只选休息角色()
    {
        var s = TestScene.New().MyHandAdd("EB06-002").MyCharacter("EB06-053")
            .OppCharacter("EB06-053").OppCharacter("EB06-053").Build();
        var me = s.Players[0];
        var source = me.Hand[0];
        AtomicOps.AddPowerThisTurn(me.Characters[0], 1000);
        Assert.Equal(2, s.HandPlayCost(0, source));
        me.Characters.Add(Card("EB06-036"));
        Assert.Equal(4, s.HandPlayCost(0, source));
        me.Hand.Remove(source);
        me.Characters.Add(source);
        var target = s.Players[1].Characters[0];
        target.IsTapped = true;
        var p = new MockPromptService().QueueChoose(target.Id.ToString());
        await Run(s, source, p);
        Assert.Single(p.ChooseHistory.Single().choices);
        Assert.Equal(2000, s.CurrentPowerOf(1, target));
        Assert.Contains(source.GainedKeywords, k => k.Keyword == "速攻" && k.Duration == KeywordDuration.ThisTurn);
        Assert.Equal(4, s.CurrentCostOf(0, source));
    }

    [Theory]
    [InlineData(false, false, false)]
    [InlineData(true, false, true)]
    [InlineData(true, true, false)]
    [InlineData(true, true, true)]
    public async Task 贾鹏两个可选步骤各自选择且不造成伤害(bool attached, bool add, bool take)
    {
        var s = TestScene.New().MyCharacter("EB06-036").Build();
        var me = s.Players[0];
        var opp = s.Players[1];
        if (attached) me.CostArea.Add(new DonCard { State = DonState.Attached, AttachedToCardId = me.Leader.Id });
        me.DonDeck.Add(new DonCard());
        var life = Card("OP18-099");
        life.IsLifeFaceUp = true;
        opp.LifeArea.Add(life);
        var p = new MockPromptService().QueueConfirm(add).QueueConfirm(take);
        await Run(s, me.Characters[0], p);
        Assert.Equal(attached ? 2 : 0, p.ConfirmHistory.Count);
        Assert.Equal(add ? 1 : 0, me.RestDonCount);
        Assert.Equal(take, opp.Hand.Contains(life));
        Assert.Equal(!take, opp.LifeArea.Contains(life));
        Assert.Equal(!take, life.IsLifeFaceUp);
        Assert.False(s.IsGameOver);
    }

    [Fact]
    public async Task 贾鹏攻击时按当前力量筛选()
    {
        var s = TestScene.New().MyCharacter("EB06-036").OppCharacter("EB06-053").OppCharacter("EB06-053").Build();
        var targets = s.Players[1].Characters;
        AtomicOps.AddPowerThisTurn(targets[1], 1000);
        var p = new MockPromptService().QueueChoose(targets[0].Id.ToString());
        await Run(s, s.Players[0].Characters[0], p, EffectTrigger.OnAttackDeclare);
        Assert.Single(p.ChooseHistory.Single().choices);
        Assert.True(targets[0].IsEffectsNullified);
        Assert.False(targets[1].IsEffectsNullified);
    }

    [Theory]
    [InlineData("OP02-002", true, 4)]
    [InlineData("OP02-002", false, 2)]
    [InlineData("EB06-001", true, 0)]
    public async Task 可比精确支付两张海军后检查领袖(string leader, bool pay, int hand)
    {
        var s = TestScene.New(leader).MyCharacter("EB06-044").MyHandAdd("EB06-044").MyHandAdd("EB06-044").Build();
        var me = s.Players[0];
        me.Deck.AddRange(Enumerable.Range(0, 6).Select(_ => Card("EB06-002")));
        var p = new MockPromptService().QueueChoose(me.Hand.Take(pay ? 2 : 1).Select(c => c.Id.ToString()).ToArray());
        await Run(s, me.Characters[0], p);
        Assert.Equal(hand, me.Hand.Count);
        Assert.Equal(pay ? 2 : 0, me.Trash.Count);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task 路飞先支付自身再按完整名称和力量登场(bool pay)
    {
        var s = TestScene.New().MyCharacter("EB06-047").Build();
        var me = s.Players[0];
        var source = me.Characters[0];
        // 当前卡池未收录该数值的同名角色，使用独立的测试卡验证筛选。
        var target = new CardInstance { Info = new CardInfo { Number = "TEST-047", Color = "黑",
            Kind = CardKind.Character, Property = "打", Power = 1000, Name = "蒙奇·D·路飞" } };
        me.Trash.AddRange([target, Card("EB06-002"), Card("EB06-047")]);
        var p = new MockPromptService().QueueConfirm(pay).QueueChoose(target.Id.ToString());
        await Run(s, source, p, EffectTrigger.ActivatedMain);
        Assert.Equal(pay, me.Trash.Contains(source));
        Assert.Equal(pay ? target : source, Assert.Single(me.Characters));
        if (pay) Assert.Single(Assert.Single(p.ChooseHistory).choices);
    }

    [Fact]
    public async Task 甘福尔按对手生命数和当前费用筛选可击倒目标()
    {
        var s = TestScene.New().MyCharacter("EB06-053").MyHandAdd("EB06-004")
            .OppCharacter("EB06-044").OppCharacter("EB06-002").Build();
        var me = s.Players[0];
        var opp = s.Players[1];
        opp.LifeArea.AddRange(Enumerable.Range(0, 3).Select(_ => Card("EB06-004")));
        var target = opp.Characters[0];
        var p = new MockPromptService().QueueChoose(me.Hand[0].Id.ToString()).QueueChoose(target.Id.ToString());
        await Run(s, me.Characters[0], p);
        Assert.Contains("阻挡者", me.Characters[0].Info.Abilities);
        Assert.Empty(me.Hand);
        Assert.Single(p.ChooseHistory.Last().choices);
        Assert.Contains(target, opp.Trash);
    }
}
