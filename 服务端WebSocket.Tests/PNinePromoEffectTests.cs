using GrandUMI.Cards;
using GrandUMI.Effects;
using GrandUMI.Game;
using Xunit;

namespace GrandUMI.Tests;

public sealed class PNinePromoEffectTests
{
    private static CardInstance Card(string number) => new() { Info = CardDatabase.Get(number)! };
    private static string Id(CardInstance c) => c.Id.ToString();

    private static CardInstance Sample(string name = "训练角色", int power = 3000, string property = "打",
        CardKind kind = CardKind.Character, params string[] keywords) => new()
    {
        Info = new CardInfo { Number = "TEST-099", Name = name, Kind = kind, Property = property,
            Color = "红", Power = power, Cost = 4, Keywords = keywords }
    };

    [Fact]
    public void PrintedRulesAndVanillaCards()
    {
        _ = TestScene.New();
        Assert.True(Card("P-162").MatchesName("山智"));
        Assert.True(OncePerTurnEffectCatalog.Contains("P-163"));
        foreach (var number in new[] { "P-158", "P-161" })
        {
            Assert.Empty(Card(number).Info.EffectTags);
            Assert.Null(ScriptedEffectRegistry.TryGet(number));
        }
    }

    [Fact]
    public async Task NewgateAndAceAffectChosenCharactersAtCurrentPower()
    {
        var state = TestScene.New().MyCharacter("P-152").MyCharacter("P-153").Build();
        var me = state.Players[0];
        var opp = state.Players[1];
        var a = Sample(power: 6000);
        var b = Sample(power: 6001);
        var c = Sample(power: 4000);
        opp.Characters.AddRange([a, b, c]);
        await EffectRuntime.Resolve(state, 0, me.Characters[1], EffectTrigger.OnEnterField,
            new MockPromptService().QueueChoose(Id(a), Id(b)));
        Assert.Equal(-3000, a.PowerModThisTurn);
        Assert.Equal(-3000, b.PowerModThisTurn);
        Assert.Equal(0, c.PowerModThisTurn);
        var prompts = new MockPromptService().QueueChoose(Id(a));
        await EffectRuntime.Resolve(state, 0, me.Characters[0], EffectTrigger.OnEnterField, prompts);
        Assert.Contains(a, opp.Trash);
        Assert.DoesNotContain(Id(b), prompts.ChooseHistory.First().choices);
        Assert.All(me.Characters.Append(me.Leader), card => Assert.Equal(2000, card.PowerModThisTurn));
    }

    [Theory]
    [InlineData("OP03-001", true, true)]
    [InlineData("OP03-001", false, false)]
    [InlineData("OP01-001", true, false)]
    public async Task LuffyPaysThreeDonThenChecksAceLeader(string leader, bool pay, bool plays)
    {
        var state = TestScene.New(leader).MyCharacter("P-154").Build();
        var me = state.Players[0];
        var target = Sample("波特夹斯·D·艾斯", 8000);
        var over = Sample("波特夹斯·D·艾斯", 8001);
        me.Hand.AddRange([over, target]);
        me.CostArea.AddRange(Enumerable.Range(0, 4).Select(_ => new DonCard { State = DonState.Active }));
        var prompts = new MockPromptService().QueueConfirm(pay)
            .QueueChoose(me.CostArea.Take(3).Select(d => d.Id.ToString()).ToArray()).QueueChoose(Id(target));
        await EffectRuntime.Resolve(state, 0, me.Characters[0], EffectTrigger.OnEnterField, prompts);
        Assert.Equal(pay ? 3 : 0, me.CostArea.Count(d => d.State == DonState.Rest));
        Assert.Equal(plays, me.Characters.Contains(target));
        Assert.Contains(over, me.Hand);
        if (plays) Assert.DoesNotContain(Id(over), prompts.ChooseHistory.Last().choices);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task KoLuffyRequiresDonOnLeader(bool leaderHasDon)
    {
        var state = TestScene.New().MyCharacter("P-161").Build();
        var me = state.Players[0];
        me.CostArea.Add(new DonCard { State = DonState.Attached, AttachedToCardId = leaderHasDon ? me.Leader.Id : me.Characters[0].Id });
        var target = Sample("草帽角色", 6000, "打", CardKind.Character, "草帽一伙");
        var over = Sample("草帽角色", 6001, "打", CardKind.Character, "草帽一伙");
        me.Hand.AddRange([target, over]);
        var prompts = new MockPromptService().QueueChoose(Id(target));
        await EffectRuntime.Resolve(state, 0, Card("P-159"), EffectTrigger.OnKO, prompts);
        Assert.Equal(leaderHasDon, me.Characters.Contains(target));
        if (leaderHasDon) Assert.DoesNotContain(Id(over), prompts.ChooseHistory.Single().choices);
    }

    [Theory]
    [InlineData("P-160", true)]
    [InlineData("P-162", true)]
    [InlineData("P-160", false)]
    [InlineData("P-162", false)]
    public async Task SearchMatchesPrintedConditionAndDiscardsAfterBottomOrder(string number, bool take)
    {
        var state = TestScene.New().MyCharacter(number).Build();
        var me = state.Players[0];
        var target = number == "P-160" ? Sample(property: "知") : Sample("王国事件", 0, "", CardKind.Event, "阿拉巴斯坦王国");
        var top = new[] { Sample(), target, Sample(), Sample(), Sample() };
        var sixth = Sample();
        me.Deck.AddRange(top.Append(sixth));
        var discard = Sample();
        me.Hand.Add(discard);
        var remainder = top.Where(c => !take || c != target).Reverse().ToList();
        var prompts = new MockPromptService().QueueChoose(take ? [Id(target)] : Array.Empty<string>())
            .QueueChoose(remainder.Select(Id).ToArray()).QueueChoose(Id(discard));
        await EffectRuntime.Resolve(state, 0, me.Characters[0], EffectTrigger.OnEnterField, prompts);
        Assert.Equal(new[] { Id(target) }, prompts.ChooseHistory[0].choices);
        Assert.Equal(take, me.Hand.Contains(target));
        Assert.Equal(remainder.Prepend(sixth), me.Deck);
        Assert.Contains(discard, me.Trash);
    }

    [Theory]
    [InlineData(2, true)]
    [InlineData(3, false)]
    public async Task ViviLifeTriggerChecksOpponentLife(int life, bool played)
    {
        var state = TestScene.New().Build();
        var vivi = Card("P-160");
        state.Players[0].Trash.Add(vivi);
        state.Players[1].LifeArea.AddRange(Enumerable.Range(0, life).Select(_ => Sample()));
        await EffectRuntime.Resolve(state, 0, vivi, EffectTrigger.OnLifeRevealTrigger, new MockPromptService());
        Assert.Equal(played, state.Players[0].Characters.Contains(vivi));
    }

    [Theory]
    [InlineData(0, 1, 3)]
    [InlineData(1, 1, 3)]
    [InlineData(1, 0, 0)]
    public async Task MihawkChecksCurrentCostOnEitherBoardAndConsumesUseAfterPayment(int side, int modifier, int attached)
    {
        var state = TestScene.New("P-163").Build();
        var me = state.Players[0];
        var field = Sample();
        field.CostModThisTurn = modifier;
        state.Players[side].Characters.Add(field);
        var don = new DonCard { State = DonState.Active };
        me.CostArea.AddRange([don, new() { State = DonState.Rest }, new() { State = DonState.Rest }, new() { State = DonState.Rest }]);
        await EffectRuntime.Resolve(state, 0, me.Leader, EffectTrigger.ActivatedMain, new MockPromptService().QueueChooseEmpty());
        Assert.Empty(me.TurnOnceUsed);
        await EffectRuntime.Resolve(state, 0, me.Leader, EffectTrigger.ActivatedMain,
            new MockPromptService().QueueChoose(don.Id.ToString()).QueueOption(3));
        Assert.Equal(attached, me.AttachedDonCount(me.Leader.Id));
        Assert.Single(me.TurnOnceUsed);
        await EffectRuntime.Resolve(state, 0, me.Leader, EffectTrigger.ActivatedMain, new MockPromptService().QueueChoose(Id(me.Leader)));
        Assert.False(me.Leader.IsTapped);
    }
}
