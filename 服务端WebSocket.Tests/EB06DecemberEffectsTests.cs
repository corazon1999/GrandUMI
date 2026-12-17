using GrandUMI.Cards;
using GrandUMI.Effects;
using GrandUMI.Game;
using Xunit;

namespace GrandUMI.Tests;

public sealed class EB06DecemberEffectsTests
{
    private static CardInstance Card(string number) => new() { Info = CardDatabase.Get(number)! };
    private static string Id(CardInstance card) => card.Id.ToString();
    private static (GameState s, PlayerState me, PlayerState opp, CardInstance source) Setup(
        string number, string leader = "EB06-001")
    {
        var state = TestScene.New(leader).Build();
        var me = state.Players[0];
        var source = Card(number);
        if (source.Info.Kind == CardKind.Character) me.Characters.Add(source);
        me.Deck.Clear();
        me.Deck.AddRange(Enumerable.Range(0, 8).Select(_ => Card("EB06-004")));
        return (state, me, state.Players[1], source);
    }

    private static Task Run(GameState s, CardInstance card, MockPromptService prompts,
        EffectTrigger trigger = EffectTrigger.OnEnterField)
        => EffectRuntime.Resolve(s, 0, card, trigger, prompts);

    [Fact]
    public void 摩根无效果且有两千反击()
    {
        var (_, _, _, card) = Setup("EB06-004");
        Assert.Equal(2000, card.Info.Counter);
        Assert.Equal(6000, card.Info.Power);
        Assert.Empty(card.Info.EffectTags);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task 幸运鲁支付自身后按当前力量送废且不触发小八的KO(bool pay)
    {
        var (s, me, opp, source) = Setup("EB06-008");
        var legal = Card("EB06-025");
        var strong = Card("EB06-004");
        strong.PowerModThisTurn = 1000;
        opp.Characters.AddRange([strong, legal]);
        var prompts = new MockPromptService().QueueConfirm(pay);
        await Run(s, source, prompts, EffectTrigger.OnOppAttackDeclare);
        Assert.Equal(pay, me.Trash.Contains(source));
        Assert.Equal(pay, opp.Trash.Contains(legal));
        Assert.Contains(strong, opp.Characters);
        if (pay) Assert.Equal([Id(legal)], Assert.Single(prompts.ChooseHistory).choices);
        else Assert.Empty(prompts.ChooseHistory);
    }

    [Theory]
    [InlineData("OP09-022", true)]
    [InlineData("EB06-001", false)]
    public async Task 艾狄欧依次休息KO并封锁剩余角色(string leader, bool enabled)
    {
        var (s, _, opp, source) = Setup("EB06-012", leader);
        var target = Card("EB06-004");
        var survivor = Card("EB06-015");
        survivor.IsTapped = true;
        opp.Characters.AddRange([target, survivor]);
        var prompts = new MockPromptService();
        await Run(s, source, prompts);
        Assert.Equal(enabled, opp.Trash.Contains(target));
        Assert.Equal(enabled, survivor.CannotActivateNextReset);
        Assert.Equal(enabled ? 3 : 0, prompts.ChooseHistory.Count);
        if (enabled) Assert.Equal([Id(target)], prompts.ChooseHistory[1].choices);
    }

    [Theory]
    [InlineData("EB06-004", 1, true)]
    [InlineData("EB06-004", 0, false)]
    [InlineData("EB06-012", 1, false)]
    public async Task 爱比达仅能代替其他东海角色因对方效果离场(string number, int side, bool saved)
    {
        var (s, me, _, source) = Setup("EB06-013");
        var ally = Card(number);
        me.Characters.Add(ally);
        await AtomicOps.KOByEffectAsync(s, 0, ally, new MockPromptService(), side);
        Assert.Equal(saved, me.Characters.Contains(ally));
        Assert.Equal(saved, source.IsTapped);
        await AtomicOps.KOByEffectAsync(s, 0, source, new MockPromptService(), 1);
        Assert.Contains(source, me.Trash);
    }

    [Fact]
    public async Task 爱比达可以阻止返手且休息后不能再保护()
    {
        var (s, me, opp, source) = Setup("EB06-013");
        var ally = Card("EB06-025");
        me.Characters.Add(ally);
        var enemy = Card("ST03-009");
        opp.Characters.Add(enemy);
        for (int i = 0; i < 2; i++)
        {
            await EffectRuntime.Resolve(s, 1, enemy, EffectTrigger.OnEnterField, new MockPromptService().QueueChoose(Id(ally)));
            Assert.Equal(i == 0, me.Characters.Contains(ally));
            Assert.True(source.IsTapped);
        }
        Assert.Contains(ally, me.Hand);
    }

    [Fact]
    public async Task 克里克可给对方领袖赋予对方的咚()
    {
        var (s, me, opp, source) = Setup("EB06-015");
        var eastBlue = Card("EB06-020");
        me.Hand.AddRange([eastBlue, Card("EB06-012")]);
        me.CostArea.Add(new DonCard { State = DonState.Rest });
        opp.CostArea.Add(new DonCard { State = DonState.Rest });
        var prompts = new MockPromptService().QueueChoose(Id(eastBlue)).QueueChoose(Id(opp.Leader));
        await Run(s, source, prompts);
        Assert.Equal([Id(eastBlue)], prompts.ChooseHistory[0].choices);
        Assert.Equal(3, me.Hand.Count);
        Assert.Equal(1, opp.AttachedDonCount(opp.Leader.Id));
        Assert.Equal(1, me.RestDonCount);
    }

    [Theory]
    [InlineData(EffectTrigger.OnEnterField)]
    [InlineData(EffectTrigger.OnKO)]
    public async Task 莉姆双时机检索五选二并按顺序放底(EffectTrigger trigger)
    {
        var (s, me, _, source) = Setup("EB06-018");
        var top = new[] { Card("EB06-012"), Card("EB06-004"), Card("EB06-018"), Card("EB06-025"), Card("EB06-012") };
        me.Deck.InsertRange(0, top);
        var prompts = new MockPromptService().QueueChoose(Id(top[0]), Id(top[2]))
            .QueueChoose(Id(top[3]), Id(top[4]), Id(top[1]));
        await Run(s, source, prompts, trigger);
        Assert.Equal([top[0], top[2]], me.Hand);
        Assert.Equal([top[3], top[4], top[1]], me.Deck.TakeLast(3));
        Assert.Equal(2, prompts.ChooseHistory[0].max);
    }

    [Fact]
    public async Task 莉姆检查其他同名角色原本费用且每回合仅一次()
    {
        var (s, me, _, source) = Setup("EB06-018");
        me.CostArea.AddRange(Enumerable.Range(0, 4).Select(_ => new DonCard { State = DonState.Rest }));
        var other = Card("EB06-018");
        other.CostModThisTurn = -1;
        me.Characters.Add(other);
        await Run(s, source, new(), EffectTrigger.ActivatedMain);
        Assert.Equal(0, me.ActiveDonCount);
        me.Characters.Remove(other);
        await Run(s, source, new(), EffectTrigger.ActivatedMain);
        await Run(s, source, new(), EffectTrigger.ActivatedMain);
        Assert.Equal(2, me.ActiveDonCount);
        Assert.True(OncePerTurnEffectCatalog.Contains("EB06-018", s));
    }

    [Theory]
    [InlineData(0, true)]
    [InlineData(1, false)]
    public async Task 大战枪两分支与克里克是否在场无关(int mode, bool hasKrieg)
    {
        var (s, me, opp, source) = Setup("EB06-020");
        var krieg = Card("EB06-015");
        if (hasKrieg) me.Characters.Add(krieg);
        me.CostArea.AddRange(Enumerable.Range(0, 4).Select(_ => new DonCard { State = DonState.Rest }));
        var target = Card("EB06-004");
        target.IsTapped = true;
        target.CostModThisTurn = mode == 0 ? -1 : 2;
        opp.Characters.AddRange([Card("EB06-025"), target]);
        var prompts = new MockPromptService();
        if (hasKrieg) prompts.QueueOption(3);
        await Run(s, source, prompts.QueueOption(mode), EffectTrigger.EventMain);
        Assert.Equal(hasKrieg ? 3 : 0, me.AttachedDonCount(krieg.Id));
        Assert.Equal(mode == 0, opp.Trash.Contains(target));
        Assert.Equal(mode == 1, target.CannotActivateNextReset);
    }

    [Fact]
    public async Task 小八主动放废后按指定顺序回底且不触发KO()
    {
        var (s, me, _, source) = Setup("EB06-025");
        var top = me.Deck.Take(2).ToArray();
        await Run(s, source, new MockPromptService().QueueChoose(Id(top[1]), Id(top[0])), EffectTrigger.ActivatedMain);
        Assert.Equal([source], me.Trash);
        Assert.Empty(me.Hand);
        Assert.Equal(top.Reverse(), me.Deck.TakeLast(2));
        Assert.Equal(8, me.Deck.Count);
    }

    [Fact]
    public async Task 小八被KO抽二弃一()
    {
        var (s, me, _, source) = Setup("EB06-025");
        await AtomicOps.KOByEffectAsync(s, 0, source, new MockPromptService(), 1);
        Assert.Single(me.Hand);
        Assert.Equal(2, me.Trash.Count);
    }

    [Theory]
    [InlineData("OP10-042", true)]
    [InlineData("EB06-001", false)]
    public async Task 路西仅免费发动符合费用特征及主要时机的事件(string leader, bool playable)
    {
        var (s, me, opp, source) = Setup("EB06-027", leader);
        var legal = Card("OP10-041");
        me.Hand.AddRange([Card("OP10-060"), Card("OP06-038"), Card("EB06-020"), legal]);
        var target = Card("EB06-004");
        opp.Characters.Add(target);
        var prompts = new MockPromptService();
        await Run(s, source, prompts);
        Assert.Equal(playable, me.Trash.Contains(legal));
        Assert.Equal(playable, opp.Trash.Contains(target));
        if (playable) Assert.Equal([Id(legal)], prompts.ChooseHistory[0].choices);
    }

    [Theory]
    [InlineData("OP12-001", true, true)]
    [InlineData("OP13-003", false, true)]
    [InlineData("EB06-001", true, false)]
    public async Task 克罗卡斯阻挡与追加咚条件独立(string leader, bool attached, bool blocker)
    {
        var (s, me, _, source) = Setup("EB06-034", leader);
        me.DonDeck.Add(new DonCard());
        if (attached) me.CostArea.Add(new DonCard { State = DonState.Attached, AttachedToCardId = me.Leader.Id });
        await Run(s, source, new());
        Assert.Equal(blocker, s.HasContinuousKeyword(source, "阻挡者"));
        Assert.Equal(attached ? 1 : 0, me.RestDonCount);
    }
}
