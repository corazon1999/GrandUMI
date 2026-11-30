using GrandUMI.Cards;
using GrandUMI.Effects;
using GrandUMI.Game;
using GrandUMI.Game.PhaseFlow;
using Xunit;

namespace GrandUMI.Tests;

public sealed class EB06StarterCardEffectsTests
{
    private static CardInstance Card(string number) => new() { Info = CardDatabase.Get(number)! };
    private static string Id(CardInstance card) => card.Id.ToString();
    private static GameState Scene(string leader = "ST37-001")
    {
        var state = TestScene.New(leader).Build();
        foreach (var player in state.Players)
            player.Deck.AddRange(Enumerable.Range(0, 12).Select(_ => Card("OP15-004")));
        return state;
    }

    private static CardInstance AddCharacter(PlayerState player, string number)
    {
        var card = Card(number);
        player.Characters.Add(card);
        return card;
    }

    private static DonCard AddDon(PlayerState player, DonState state)
    {
        var don = new DonCard { State = state };
        player.CostArea.Add(don);
        return don;
    }

    [Theory]
    [InlineData("EB06", 1)]
    [InlineData("ST37", 7)]
    [InlineData("ST38", 7)]
    public void 新系列卡牌与各时机通过加载及运行时登记(string set, int count)
    {
        var state = Scene();
        var cards = CardDatabase.GetBySet(set);
        Assert.Equal(count, cards.Count);
        foreach (var info in cards)
        {
            Assert.Equal(CardPlayability.Playable, info.Playability);
            var effect = ScriptedEffectRegistry.TryGet(info.Number);
            Assert.NotNull(effect);
            foreach (string tag in info.EffectTags) Assert.True(effect.HandlesTrigger(Enum.Parse<EffectTrigger>(tag)), info.Number);
            if (info.Trigger is { Length: > 0 })
                Assert.True(effect.HandlesTrigger(EffectTrigger.OnLifeRevealTrigger), info.Number);
        }
        Assert.Contains("阻挡者", CardDatabase.Get("ST37-006")!.Abilities);
        Assert.Contains("速攻", CardDatabase.Get("ST37-007")!.Abilities);
        Assert.True(OncePerTurnEffectCatalog.Contains("ST37-013", state));
    }

    [Theory]
    [InlineData("合格", true)]
    [InlineData("缺一张", false)]
    [InlineData("名称重复", false)]
    [InlineData("别名重复", false)]
    [InlineData("缺特征", false)]
    public async Task 东海路飞支付咚后检查五个不同名称及双特征(string condition, bool applies)
    {
        var state = Scene("EB06-001");
        var me = state.Players[0];
        var opponent = state.Players[1];
        var cost = AddDon(me, DonState.Active);
        foreach (string name in new[] { "甲", "乙", "丙", "丁", condition == "名称重复" ? "丁" : "戊" }
            .Take(condition == "缺一张" ? 4 : 5))
        {
            me.Characters.Add(new CardInstance
            {
                Info = new CardInfo
                {
                    Number = "OP15-004", Name = name, Color = "红", Property = "打",
                    Power = 9000, Kind = CardKind.Character,
                    Keywords = name == "戊" && condition == "缺特征" ? ["东海"] : ["东海", "草帽一伙"]
                },
            });
        }
        if (condition == "别名重复") me.Characters[4].NameAliases.Add("丁");
        opponent.Leader.PowerModThisTurn = 1500;
        me.Characters[0].PowerModThisTurn = 1000;
        var prompts = new MockPromptService().QueueChoose(cost.Id.ToString());

        await EffectRuntime.Resolve(state, 0, me.Leader, EffectTrigger.ActivatedMain, prompts);

        Assert.Equal(DonState.Rest, cost.State);
        Assert.All(me.Characters, card => Assert.Equal(applies ? 6500 : 9000, state.OriginalPowerOf(0, card)));
        Assert.Equal(applies ? 7500 : 10000, state.CurrentPowerOf(0, me.Characters[0]));
        opponent.Leader.PowerModThisTurn = 0;
        Assert.Equal(applies ? 6500 : 9000, state.OriginalPowerOf(0, me.Characters[0]));
        TurnEngine.EnterEndPhase(state);
        Assert.All(me.Characters, card => Assert.Equal(9000, state.OriginalPowerOf(0, card)));
    }

    [Fact]
    public async Task 东海路飞拒绝失效的活跃咚选择()
    {
        var state = Scene("EB06-001");
        var me = state.Players[0];
        var active = AddDon(me, DonState.Active);
        var rested = AddDon(me, DonState.Rest);
        var prompts = new MockPromptService().QueueChoose(rested.Id.ToString());
        await EffectRuntime.Resolve(state, 0, me.Leader, EffectTrigger.ActivatedMain, prompts);
        Assert.Equal(DonState.Active, active.State);
        Assert.Equal(new[] { active.Id.ToString() }, Assert.Single(prompts.ChooseHistory).choices);
    }

    [Theory]
    [InlineData("ST37-001", -2000)]
    [InlineData("OP15-001", 0)]
    public async Task 奈美先废弃自身再查领袖特征(string leader, int delta)
    {
        var state = Scene(leader);
        var me = state.Players[0];
        var nami = AddCharacter(me, "ST37-005");
        var enemy = AddCharacter(state.Players[1], "ST37-006");
        var prompts = new MockPromptService().QueueChoose(Id(enemy));

        await EffectRuntime.Resolve(state, 0, nami, EffectTrigger.ActivatedMain, prompts);

        Assert.Contains(nami, me.Trash);
        Assert.Empty(me.Characters);
        Assert.Equal(delta, enemy.PowerModThisTurn);
    }

    [Fact]
    public async Task 艾斯登场仅降低对方角色力量()
    {
        var state = Scene();
        var ace = AddCharacter(state.Players[0], "ST37-006");
        var enemy = AddCharacter(state.Players[1], "ST38-008");
        var prompts = new MockPromptService().QueueChoose(Id(enemy));

        await EffectRuntime.Resolve(state, 0, ace, EffectTrigger.OnEnterField, prompts);

        Assert.Equal(-3000, enemy.PowerModThisTurn);
        Assert.Equal(new[] { Id(enemy) }, Assert.Single(prompts.ChooseHistory).choices);
    }

    [Fact]
    public async Task 预组路飞按当前力量查目标且取消弃牌不会消耗次数()
    {
        var state = Scene();
        var me = state.Players[0];
        var luffy = AddCharacter(me, "ST37-007");
        var first = Card("OP15-004");
        var second = Card("OP15-004");
        me.Hand.AddRange([first, second]);
        var valid = AddCharacter(state.Players[1], "ST37-006");
        var invalid = AddCharacter(state.Players[1], "ST37-006");
        valid.PowerModThisTurn = 2000;
        invalid.PowerModThisTurn = 3000;

        await EffectRuntime.Resolve(state, 0, luffy, EffectTrigger.ActivatedMain,
            new MockPromptService().QueueChooseEmpty());
        Assert.Empty(me.OncePerTurnEffectUsedCardIds);

        var prompts = new MockPromptService().QueueChoose(Id(first)).QueueChoose(Id(valid));
        await EffectRuntime.Resolve(state, 0, luffy, EffectTrigger.ActivatedMain, prompts);
        await EffectRuntime.Resolve(state, 0, luffy, EffectTrigger.ActivatedMain, new MockPromptService());

        Assert.Equal(new[] { Id(valid) }, prompts.ChooseHistory[1].choices);
        Assert.True(valid.IsEffectsNullified);
        Assert.False(invalid.IsEffectsNullified);
        Assert.Contains(luffy.Id, me.OncePerTurnEffectUsedCardIds);
        Assert.Equal(second, Assert.Single(me.Hand));
        TurnEngine.EnterEndPhase(state);
        Assert.False(valid.IsEffectsNullified);
    }

    [Theory]
    [InlineData(4, true)]
    [InlineData(5, false)]
    [InlineData(5, true)]
    public async Task 薇薇只赋予休息咚且弃牌分支独立结算(int opponentHandCount, bool attach)
    {
        var state = Scene();
        var me = state.Players[0];
        var opponent = state.Players[1];
        var vivi = AddCharacter(me, "ST37-013");
        var cost = Card("OP15-004");
        me.Hand.Add(cost);
        var active = AddDon(me, DonState.Active);
        var rested = AddDon(me, DonState.Rest);
        opponent.Hand.AddRange(Enumerable.Range(0, opponentHandCount).Select(_ => Card("OP15-004")));
        var wanted = opponent.Hand.Last();
        var prompts = new MockPromptService().QueueChoose(Id(cost)).QueueChoose(Id(me.Leader))
            .QueueOption(attach ? 1 : 0).QueueChoose(Id(wanted));

        await EffectRuntime.Resolve(state, 0, vivi, EffectTrigger.ActivatedMain, prompts);

        Assert.Contains(cost, me.Trash);
        Assert.Contains(vivi.Id, me.OncePerTurnEffectUsedCardIds);
        Assert.Equal(DonState.Active, active.State);
        Assert.Equal(attach ? DonState.Attached : DonState.Rest, rested.State);
        Assert.Equal(attach ? me.Leader.Id : (Guid?)null, rested.AttachedToCardId);
        Assert.Equal(4, opponent.Hand.Count);
        Assert.Equal(opponentHandCount >= 5, opponent.Trash.Contains(wanted));
    }

    [Fact]
    public async Task 薇薇被KO可从手牌登场原费用五以下的任意角色()
    {
        var state = Scene();
        var me = state.Players[0];
        var vivi = AddCharacter(me, "ST37-013");
        var candidate = Card("ST38-004");
        var tooExpensive = Card("ST37-006");
        me.Hand.AddRange([candidate, tooExpensive, Card("ST37-015")]);
        var prompts = new MockPromptService().QueueChoose(Id(candidate)).QueueChooseEmpty();
        await AtomicOps.KOByEffectAsync(state, 0, vivi, prompts, actingSide: 1);

        Assert.Contains(vivi, me.Trash);
        Assert.Contains(candidate, me.Characters);
        Assert.Equal(new[] { Id(candidate) }, prompts.ChooseHistory[0].choices);
    }

    [Fact]
    public async Task 预组反击检测角色特征但生命触发不依赖场上特征且属于直接废弃()
    {
        var state = Scene();
        var me = state.Players[0];
        var opponent = state.Players[1];
        var source = Card("ST37-015");
        var wrongTrait = AddCharacter(me, "ST38-004");
        var prompts = new MockPromptService().QueueChoose(Id(me.Leader));
        await EffectRuntime.ResolvePlayedEvent(state, 0, source, EffectTrigger.EventCounter, prompts);
        Assert.Empty(prompts.ChooseHistory);
        Assert.Equal(0, me.Leader.PowerModThisBattle);
        me.Characters.Remove(wrongTrait);
        await EffectRuntime.ResolvePlayedEvent(state, 0, source, EffectTrigger.EventCounter, prompts);
        Assert.Equal(4000, me.Leader.PowerModThisBattle);

        AddCharacter(me, "ST38-004");
        var target = AddCharacter(opponent, "ST38-003");
        target.PowerModThisTurn = -1000;
        var candidate = Card("ST38-004");
        opponent.Hand.Add(candidate);
        prompts = new MockPromptService().QueueChoose(Id(target));
        await EffectRuntime.Resolve(state, 0, source, EffectTrigger.OnLifeRevealTrigger, prompts);
        Assert.Contains(target, opponent.Trash);
        Assert.Contains(candidate, opponent.Hand);
        Assert.Single(prompts.ChooseHistory);
    }

    [Fact]
    public async Task 预组主要按原本力量直接废弃且另一生命触发可选领袖()
    {
        var state = Scene();
        var opponent = state.Players[1];
        var source = Card("ST37-016");
        var valid = AddCharacter(opponent, "ST37-007");
        valid.PowerModThisTurn = 3000;
        var invalid = AddCharacter(opponent, "ST37-007");
        invalid.OriginalPowerOverride = 11000;
        invalid.PowerModThisTurn = -2000;
        var prompts = new MockPromptService().QueueChoose(Id(valid));
        await EffectRuntime.ResolvePlayedEvent(state, 0, source, EffectTrigger.EventMain, prompts);
        Assert.Equal(new[] { Id(valid) }, Assert.Single(prompts.ChooseHistory).choices);
        Assert.Contains(valid, opponent.Trash);
        Assert.Contains(invalid, opponent.Characters);

        await EffectRuntime.Resolve(state, 0, source, EffectTrigger.OnLifeRevealTrigger,
            new MockPromptService().QueueChoose(Id(opponent.Leader)));
        Assert.Equal(-3000, opponent.Leader.PowerModThisTurn);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task 全周日登场由对手弃牌且被KO时过滤两种同名写法再降低力量(bool playsCharacter)
    {
        var state = Scene("ST38-001");
        var me = state.Players[0];
        var opponent = state.Players[1];
        var source = AddCharacter(me, "ST38-003");
        var target = AddCharacter(opponent, "ST37-007");
        var discarded = Card("ST37-015");
        opponent.Hand.AddRange([Card("ST37-016"), discarded]);
        await EffectRuntime.Resolve(state, 0, source, EffectTrigger.OnEnterField,
            new MockPromptService().QueueChoose(Id(discarded)));
        Assert.Equal(discarded, Assert.Single(opponent.Trash));

        var candidate = Card("ST38-004");
        me.Hand.AddRange([Card("OP01-079"), Card("OP12-075"), Card("ST38-008"), candidate]);
        var prompts = new MockPromptService();
        if (playsCharacter) prompts.QueueChoose(Id(candidate));
        else prompts.QueueChooseEmpty();
        prompts.QueueChoose(Id(target)).QueueChooseEmpty();
        await AtomicOps.KOByEffectAsync(state, 0, source, prompts, actingSide: 1);

        Assert.Equal(new[] { Id(candidate) }, prompts.ChooseHistory[0].choices);
        Assert.Equal(playsCharacter, me.Characters.Contains(candidate));
        Assert.Equal(-2000, target.PowerModThisTurn);
    }

    [Theory]
    [InlineData(0, EffectTrigger.OnKO)]
    [InlineData(1, EffectTrigger.OnEnterField)]
    public async Task 黄金周两个时机可以退回任意一方当前费用二以下的角色(int side, EffectTrigger trigger)
    {
        var state = Scene("ST38-001");
        var source = Card("ST38-004");
        var target = AddCharacter(state.Players[side], "ST38-011");
        target.CostModThisTurn = -1;
        var invalid = AddCharacter(state.Players[1 - side], "ST38-011");
        var prompts = new MockPromptService().QueueChoose(Id(target));

        await EffectRuntime.Resolve(state, 0, source, trigger, prompts);

        Assert.Equal(new[] { Id(target) }, Assert.Single(prompts.ChooseHistory).choices);
        Assert.Contains(target, state.Players[side].Hand);
        Assert.Contains(invalid, state.Players[1 - side].Characters);
    }

    [Fact]
    public async Task 克洛克达尔的复活与KO各为一个分支()
    {
        var state = Scene("ST38-001");
        var me = state.Players[0];
        var opponent = state.Players[1];
        var source = AddCharacter(me, "ST38-008");
        var recover = Card("ST38-004");
        me.Trash.AddRange([Card("ST37-005"), recover]);
        var target = AddCharacter(opponent, "ST37-007");
        target.CostModThisTurn = -2;
        var prompts = new MockPromptService().QueueOption(0).QueueChoose(Id(recover)).QueueChooseEmpty();
        await EffectRuntime.Resolve(state, 0, source, EffectTrigger.OnEnterField, prompts);
        Assert.Equal(new[] { Id(recover) }, prompts.ChooseHistory[0].choices);
        Assert.Contains(recover, me.Characters);
        Assert.Contains(target, opponent.Characters);

        prompts = new MockPromptService().QueueOption(1).QueueChoose(Id(target));
        await AtomicOps.KOByEffectAsync(state, 0, source, prompts, actingSide: 1);
        Assert.Contains(target, opponent.Trash);
        Assert.Single(prompts.ChooseHistory);
    }

    [Fact]
    public async Task 加尔迪诺先抽后弃并在被KO时按当前费用KO目标()
    {
        var state = Scene("ST38-001");
        var me = state.Players[0];
        var mr3 = AddCharacter(me, "ST38-011");
        var drawn = me.Deck[0];
        var target = AddCharacter(state.Players[1], "ST37-007");
        target.CostModThisTurn = -5;

        await EffectRuntime.Resolve(state, 0, mr3, EffectTrigger.OnEnterField,
            new MockPromptService().QueueChoose(Id(drawn)));
        Assert.Equal(drawn, Assert.Single(me.Trash));
        Assert.Empty(me.Hand);
        await AtomicOps.KOByEffectAsync(state, 0, mr3, new MockPromptService().QueueChoose(Id(target)), actingSide: 1);
        Assert.Contains(target, state.Players[1].Trash);
    }

    [Fact]
    public async Task 蓝色事件主要送任一方角色到卡组底且反击只提升领袖力量()
    {
        var state = Scene("ST38-001");
        var me = state.Players[0];
        var source = Card("ST38-015");
        var target = AddCharacter(me, "ST37-005");
        await EffectRuntime.ResolvePlayedEvent(state, 0, source, EffectTrigger.EventMain,
            new MockPromptService().QueueChoose(Id(target)));
        Assert.Equal(target, me.Deck.Last());

        state = Scene();
        me = state.Players[0];
        target = AddCharacter(me, "ST37-005");
        await EffectRuntime.ResolvePlayedEvent(state, 0, source, EffectTrigger.EventMain,
            new MockPromptService().QueueChoose(Id(target)));
        Assert.Contains(target, me.Characters);
        await EffectRuntime.ResolvePlayedEvent(state, 0, source, EffectTrigger.EventCounter, new MockPromptService());
        Assert.Equal(3000, me.Leader.PowerModThisBattle);
        Assert.Equal(0, target.PowerModThisBattle);
    }

    [Theory]
    [InlineData(0, false)]
    [InlineData(1, false)]
    [InlineData(1, true)]
    public async Task 黑色事件可横置零张或一张额外咚并回收合格角色(int activeAfterPlay, bool pay)
    {
        var state = Scene("ST38-001");
        var me = state.Players[0];
        me.Hand.Add(Card("ST38-016"));
        var playCost = AddDon(me, DonState.Active);
        var extra = activeAfterPlay == 1 ? AddDon(me, DonState.Active) : null;
        var target = Card("ST38-008");
        me.Trash.AddRange([Card("ST38-015"), Card("ST37-005"), target]);
        var result = CardPlayer.Play(state, 0, 0);
        var prompts = new MockPromptService();
        if (pay) prompts.QueueChoose(extra!.Id.ToString());
        else if (extra is not null) prompts.QueueChooseEmpty();
        prompts.QueueChoose(Id(target));

        await EffectRuntime.ResolvePlayedEvent(state, 0, result.Card, EffectTrigger.EventMain, prompts);

        Assert.Equal(new[] { Id(target) }, prompts.ChooseHistory.Last().choices);
        Assert.Contains(target, me.Hand);
        Assert.Equal(DonState.Rest, playCost.State);
        if (extra is not null) Assert.Equal(pay ? DonState.Rest : DonState.Active, extra.State);
    }

    [Theory]
    [InlineData(8, 0)]
    [InlineData(9, 4000)]
    public async Task 黑色反击事件按打出后的废弃区张数检查门槛(int trashBeforePlay, int delta)
    {
        var state = Scene("ST38-001");
        var me = state.Players[0];
        me.Trash.AddRange(Enumerable.Range(0, trashBeforePlay).Select(_ => Card("OP15-004")));
        me.Hand.Add(Card("ST38-016"));
        AddDon(me, DonState.Active);
        var result = CardPlayer.Play(state, 0, 0);

        await EffectRuntime.ResolvePlayedEvent(state, 0, result.Card, EffectTrigger.EventCounter,
            new MockPromptService().QueueChoose(Id(me.Leader)));

        Assert.Equal(delta, me.Leader.PowerModThisBattle);
    }
}
