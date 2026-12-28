using GrandUMI.Cards;
using GrandUMI.Effects;
using GrandUMI.Game;
using Xunit;

namespace GrandUMI.Tests;

public sealed class EB06December28Tests
{
    private static CardInstance Card(string n) => new() { Info = CardDatabase.Get(n)! };
    private static string Id(CardInstance c) => c.Id.ToString();
    private static Task Run(GameState s, CardInstance c, MockPromptService p,
        EffectTrigger trigger = EffectTrigger.OnEnterField) => EffectRuntime.Resolve(s, 0, c, trigger, p);

    [Fact]
    public async Task 日熊只看原本力量且与摩根分开()
    {
        var s = TestScene.New().MyCharacter("EB06-004").OppCharacter("EB06-025").OppCharacter("EB06-006").Build();
        var source = s.Players[0].Characters.Single();
        var opp = s.Players[1];
        var weak = opp.Characters[0];
        Assert.Equal("日熊", source.Info.Name);
        Assert.Equal("摩根", opp.Characters[1].Info.Name);
        AtomicOps.AddPowerThisTurn(weak, 4000);
        AtomicOps.AddPowerThisTurn(opp.Characters[1], -5000);
        var p = new MockPromptService().QueueChoose(Id(weak));
        await Run(s, source, p);
        Assert.Equal([Id(weak)], p.ChooseHistory.First().choices);
        Assert.Contains(weak, opp.Trash);
    }

    [Theory]
    [InlineData("OP09-001", true)]
    [InlineData("EB06-001", false)]
    public async Task 红发事件可选两张减力并重新按当前力量筛选送废(string leader, bool active)
    {
        var s = TestScene.New(leader).OppCharacter("EB06-035").OppCharacter("EB06-015").OppCharacter("EB06-025").Build();
        var opp = s.Players[1];
        var targets = opp.Characters.ToArray();
        var p = new MockPromptService().QueueChoose(Id(targets[0]), Id(targets[1])).QueueChoose(Id(targets[0]));
        var source = Card("EB06-011");
        Assert.Equal("红", source.Info.Color);
        await Run(s, source, p, EffectTrigger.EventMain);
        Assert.Equal(active ? 3000 : 8000, s.CurrentPowerOf(1, targets[1]));
        Assert.Equal(active, opp.Trash.Contains(targets[0]));
        if (active) Assert.Equal([Id(targets[0]), Id(targets[2])], p.ChooseHistory[1].choices);
        else Assert.Empty(p.ChooseHistory);
    }

    [Fact]
    public async Task 红发事件生命触发不检查领袖且抽二后必须弃一()
    {
        var s = TestScene.New("EB06-001").Build();
        var me = s.Players[0];
        me.Deck.AddRange([Card("EB06-006"), Card("EB06-004"), Card("EB06-035")]);
        var p = new MockPromptService().QueueChoose(Id(me.Deck[1]));
        await Run(s, Card("EB06-011"), p, EffectTrigger.OnLifeRevealTrigger);
        Assert.Equal(1, Assert.Single(p.ChooseHistory).min);
        Assert.Equal("EB06-004", Assert.Single(me.Trash).Info.Number);
        Assert.Single(me.Hand);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task 路西返手支付后按包括休息和已赋予的咚数登场萨波(bool pay)
    {
        var s = TestScene.New().MyCharacter("EB06-026").MyCharacter("EB06-027").MyCharacter("EB06-015")
            .MyHandAdd("P-044").MyHandAdd("EB02-002").Build();
        var me = s.Players[0];
        var cost = me.Characters[1];
        var sabo = me.Hand[0];
        AtomicOps.AddPowerThisTurn(cost, -3000);
        me.CostArea.AddRange([new DonCard { State = DonState.Rest }, new DonCard { State = DonState.Active },
            new DonCard { State = DonState.Attached, AttachedToCardId = cost.Id }]);
        var p = new MockPromptService().QueueChoose(pay ? Id(cost) : "").QueueChoose(Id(sabo));
        await Run(s, me.Characters[0], p);
        Assert.Equal([Id(cost)], p.ChooseHistory[0].choices);
        Assert.Equal(pay, me.Hand.Contains(cost));
        Assert.Equal(pay, me.Characters.Contains(sabo));
        if (pay) Assert.Equal([Id(sabo)], p.ChooseHistory[1].choices);
        else Assert.Single(p.ChooseHistory);
    }

    [Fact]
    public async Task 斯托亚按废弃事件实时加力且每回合只替代自身一次()
    {
        var s = TestScene.New().MyCharacter("EB06-028").MyCharacter("EB06-006").Build();
        var me = s.Players[0];
        var source = me.Characters[0];
        me.Trash.AddRange(Enumerable.Range(0, 3).Select(_ => Card("EB06-011")));
        me.Hand.AddRange(Enumerable.Range(0, 4).Select(_ => Card("EB06-060")));
        var p = new MockPromptService().QueueChoose(Id(me.Hand[0]), Id(me.Hand[1]));
        await Run(s, source, p);
        await AtomicOps.KOByEffectAsync(s, 0, me.Characters[1], p, 1);
        Assert.Single(me.Characters);
        Assert.Equal(5000, s.CurrentPowerOf(0, source));
        await AtomicOps.KOByEffectAsync(s, 0, source, p, 1);
        Assert.Contains(source, me.Characters);
        Assert.Equal(2, me.Hand.Count);
        Assert.Equal(6000, s.CurrentPowerOf(0, source));
        await AtomicOps.KOByEffectAsync(s, 0, source, p, 1);
        Assert.Contains(source, me.Trash);
        Assert.Equal(2, me.Hand.Count);
    }

    [Fact]
    public async Task 斯托亚能替代非击倒送废且不得替代主动离场()
    {
        var s = TestScene.New("OP09-001").OppCharacter("EB06-028").Build();
        var opp = s.Players[1];
        var source = opp.Characters[0];
        opp.Hand.AddRange([Card("EB06-006"), Card("EB06-006")]);
        var p = new MockPromptService().QueueChoose(Id(source)).QueueChoose(Id(source))
            .QueueChoose(Id(opp.Hand[0]), Id(opp.Hand[1]));
        await Run(s, Card("EB06-011"), p, EffectTrigger.EventMain);
        Assert.Empty(opp.Hand);
        Assert.Single(opp.Characters);
        opp.TurnOnceUsed.Clear();
        opp.Hand.AddRange([Card("EB06-006"), Card("EB06-006")]);
        await AtomicOps.KOByEffectAsync(s, 1, source, p, 1);
        Assert.Empty(opp.Characters);
        Assert.Equal(2, opp.Hand.Count);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task 雷利需要已赋予咚并允许原罗杰海盗团但排除同名和超限(bool attached)
    {
        var s = TestScene.New().MyCharacter("EB06-035").MyHandAdd("OP12-010")
            .MyHandAdd("EB06-035").MyHandAdd("EB06-036").MyHandAdd("EB06-006").Build();
        var me = s.Players[0];
        var target = me.Hand[0];
        me.CostArea.Add(attached ? new DonCard { State = DonState.Attached, AttachedToCardId = me.Leader.Id }
            : new DonCard { State = DonState.Rest });
        var p = new MockPromptService().QueueChoose(Id(target));
        await Run(s, me.Characters[0], p);
        Assert.Equal(attached, me.Characters.Contains(target));
        if (attached) Assert.Equal([Id(target)], p.ChooseHistory[0].choices);
        else Assert.Empty(p.ChooseHistory);
    }

    [Fact]
    public async Task 布鲁克按现费用击倒且被击倒可复活拉布()
    {
        var s = TestScene.New().MyCharacter("EB06-046").OppCharacter("EB06-006").OppCharacter("EB06-026").Build();
        var me = s.Players[0];
        var opp = s.Players[1];
        var source = me.Characters[0];
        var target = opp.Characters[0];
        target.CostModThisTurn = -3;
        opp.Characters[1].CostModThisTurn = 1;
        var laboon = Card("EB01-048");
        me.Trash.AddRange([laboon, Card("EB06-006")]);
        var p = new MockPromptService().QueueChoose(Id(target)).QueueChoose(Id(laboon));
        await Run(s, source, p);
        Assert.Contains(target, opp.Trash);
        Assert.Equal([Id(target)], p.ChooseHistory[0].choices);
        await AtomicOps.KOByEffectAsync(s, 0, source, p, 1);
        Assert.Contains(laboon, me.Characters);
        Assert.Contains(source, me.Trash);
    }

    [Theory]
    [InlineData("EB06-001", true, 4)]
    [InlineData("EB06-001", false, 0)]
    [InlineData("OP09-001", true, 0)]
    public async Task 梅丽号登场抽牌与持续力量分别判断(string leader, bool mill, int discarded)
    {
        var s = TestScene.New(leader).MyCharacter("EB06-002").MyCharacter("EB06-004").Build();
        var me = s.Players[0];
        me.Deck.AddRange(Enumerable.Range(0, 7).Select(_ => Card("EB06-006")));
        me.StageCard = Card("EB06-051");
        await Run(s, me.StageCard, new MockPromptService().QueueConfirm(mill));
        Assert.Equal(leader == "EB06-001" ? 1 : 0, me.Hand.Count);
        Assert.Equal(discarded, me.Trash.Count);
        Assert.Equal(1000, s.OriginalPowerOf(0, me.Characters[0]));
        s.CurrentTurnPlayer = 1;
        AtomicOps.AddPowerThisTurn(me.Characters[0], 2000);
        Assert.Equal(8000, s.CurrentPowerOf(0, me.Characters[0]));
        Assert.Equal(1000, s.CurrentPowerOf(0, me.Characters[1]));
        me.StageCard = null;
        Assert.Equal(3000, s.CurrentPowerOf(0, me.Characters[0]));
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task 吉隆攻击取生命可选且不触发生命牌(bool pay)
    {
        var s = TestScene.New().MyCharacter("EB06-056").OppCharacter("EB06-006").Build();
        var me = s.Players[0];
        var target = s.Players[1].Characters[0];
        var top = Card("EB06-011");
        me.LifeArea.AddRange([top, Card("EB06-006")]);
        await Run(s, me.Characters[0], new MockPromptService().QueueConfirm(pay).QueueChoose(Id(target)), EffectTrigger.OnAttackDeclare);
        Assert.Equal(pay, me.Hand.Contains(top));
        Assert.Equal(pay ? 3000 : 6000, s.CurrentPowerOf(1, target));
        Assert.Empty(me.Trash);
    }

    [Theory]
    [InlineData("OP07-001", 5, true)]
    [InlineData("OP07-001", 6, false)]
    [InlineData("EB06-001", 5, false)]
    public async Task 吉隆触发要求革命军领袖且生命合计至多五张(string leader, int total, bool play)
    {
        var s = TestScene.New(leader).Build();
        var me = s.Players[0];
        var source = Card("EB06-056");
        me.Trash.Add(source);
        me.LifeArea.Add(Card("EB06-006"));
        s.Players[1].LifeArea.AddRange(Enumerable.Range(1, total - 1).Select(_ => Card("EB06-006")));
        await Run(s, source, new MockPromptService(), EffectTrigger.OnLifeRevealTrigger);
        Assert.Equal(play, me.Characters.Contains(source));
        Assert.Equal(!play, me.Trash.Contains(source));
    }

    [Theory]
    [InlineData(EffectTrigger.EventMain)]
    [InlineData(EffectTrigger.OnLifeRevealTrigger)]
    public async Task 伟大航路主要和触发都只看顶五张并按所选顺序沉底(EffectTrigger trigger)
    {
        var s = TestScene.New().Build();
        var me = s.Players[0];
        var cards = new[] { Card("EB06-006"), Card("EB06-011"), Card("EB06-004"),
            Card("EB06-051"), Card("EB06-035"), Card("EB06-036") };
        me.Deck.AddRange(cards);
        var p = new MockPromptService().QueueChoose(Id(cards[1])).QueueChoose(Id(cards[4]), Id(cards[3]), Id(cards[2]), Id(cards[0]));
        await Run(s, Card("EB06-060"), p, trigger);
        Assert.Equal([Id(cards[1]), Id(cards[4])], p.ChooseHistory[0].choices);
        Assert.Equal(cards[1], Assert.Single(me.Hand));
        Assert.Equal([cards[5], cards[4], cards[3], cards[2], cards[0]], me.Deck);
    }
}
