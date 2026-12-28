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
    [InlineData("EB06", 39)]
    [InlineData("ST37", 17)]
    [InlineData("ST38", 17)]
    public void 新系列卡牌与各时机通过加载及运行时登记(string set, int count)
    {
        var state = Scene();
        var cards = CardDatabase.GetBySet(set);
        Assert.Equal(count, cards.Count);
        foreach (var info in cards)
        {
            Assert.Equal(CardPlayability.Playable, info.Playability);
            var effect = ScriptedEffectRegistry.TryGet(info.Number);
            if (info.Number is "EB06-006" or "ST37-004" or "ST37-011" or "ST38-002" or "ST38-014")
            {
                Assert.Empty(info.EffectTags);
                Assert.Null(effect);
                continue;
            }
            if (info.Number is "EB06-003" or "EB06-033" or "EB06-042" or "EB06-052" or "EB06-060")
            {
                var instance = new CardInstance { Info = info };
                foreach (var tag in info.EffectTags)
                    Assert.True(EffectRuntime.HasEffectForTrigger(instance, Enum.Parse<EffectTrigger>(tag)), info.Number);
                if (info.Trigger is { Length: > 0 })
                    Assert.True(EffectRuntime.HasEffectForTrigger(instance, EffectTrigger.OnLifeRevealTrigger), info.Number);
                continue;
            }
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
        var source = Card("ST37-017");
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
        opponent.Hand.AddRange([Card("ST37-017"), discarded]);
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

    [Fact]
    public async Task 耶稣布按领袖特征检索两张并自选余牌顺序()
    {
        var state = Scene("OP09-001");
        var me = state.Players[0];
        var source = AddCharacter(me, "EB06-007");
        var top = new[] { Card("EB06-007"), Card("EB06-017"), Card("EB06-007"), Card("EB06-024"), Card("EB06-017") };
        me.Deck.InsertRange(0, top);
        var prompts = new MockPromptService().QueueChoose(Id(top[0]), Id(top[2]))
            .QueueChoose(Id(top[4]), Id(top[1]), Id(top[3]));
        await EffectRuntime.Resolve(state, 0, source, EffectTrigger.OnEnterField, prompts);
        Assert.Equal(new[] { top[0], top[2] }, me.Hand.TakeLast(2));
        Assert.Equal(new[] { top[4], top[1], top[3] }, me.Deck.TakeLast(3));
        Assert.Equal(2, prompts.ChooseHistory[0].max);
        state = Scene();
        prompts = new MockPromptService();
        await EffectRuntime.Resolve(state, 0, AddCharacter(state.Players[0], "EB06-007"), EffectTrigger.OnEnterField, prompts);
        Assert.Empty(prompts.ChooseHistory);
    }

    [Fact]
    public async Task 卷乃按当前费用休息对方角色()
    {
        var state = Scene();
        var target = AddCharacter(state.Players[1], "ST38-013");
        target.CostModThisTurn = -3;
        await EffectRuntime.Resolve(state, 0, AddCharacter(state.Players[0], "EB06-017"), EffectTrigger.OnEnterField,
            new MockPromptService().QueueChoose(Id(target)));
        Assert.True(target.IsTapped);
    }

    [Theory]
    [InlineData(true, true, 0, 3, 0)]
    [InlineData(true, true, 1, 0, 3)]
    [InlineData(true, false, 1, 0, 0)]
    [InlineData(false, false, 1, 0, 4)]
    [InlineData(false, false, 2, 0, 0)]
    public async Task 巴奇按伤害来源和玩家选择弃顶(bool damage, bool attacker, int option, int own, int opponent)
    {
        var state = Scene();
        var source = AddCharacter(state.Players[0], "EB06-024");
        var prompts = new MockPromptService().QueueOption(option);
        var ownTop = state.Players[0].Deck.Take(own).ToArray();
        var otherTop = state.Players[1].Deck.Take(opponent).ToArray();
        await EffectRuntime.Resolve(state, 0, source, damage ? EffectTrigger.OnDamageToLeader : EffectTrigger.OnKO, prompts,
            new() { ["attackerId"] = Id(attacker ? source : state.Players[0].Leader), ["defenderOwner"] = 1 });
        Assert.Equal(ownTop, state.Players[0].Trash);
        Assert.Equal(otherTop, state.Players[1].Trash);
        if (damage && !attacker) Assert.Empty(prompts.OptionHistory);
    }

    [Fact]
    public async Task 恰卡佩鲁取消不消耗次数且支付后可转移攻击一次()
    {
        var state = Scene();
        var me = state.Players[0];
        var source = AddCharacter(me, "ST37-012");
        var payment = Card("ST37-016");
        me.Hand.AddRange([payment, Card("ST37-016")]);
        state.CurrentBattle = new BattleContext { AttackerPlayerIndex = 1, AttackerCardId = state.Players[1].Leader.Id,
            DefenderPlayerIndex = 0, TargetIsLeader = true };
        await EffectRuntime.Resolve(state, 0, source, EffectTrigger.OnOppAttackDeclare, new MockPromptService().QueueChooseEmpty());
        Assert.True(state.CurrentBattle.TargetIsLeader);
        await EffectRuntime.Resolve(state, 0, source, EffectTrigger.OnOppAttackDeclare, new MockPromptService().QueueChoose(Id(payment)));
        Assert.False(state.CurrentBattle.TargetIsLeader);
        Assert.Equal(source.Id, state.CurrentBattle.TargetCardId);
        var prompts = new MockPromptService();
        await EffectRuntime.Resolve(state, 0, source, EffectTrigger.OnOppAttackDeclare, prompts);
        Assert.Empty(prompts.ChooseHistory);
        Assert.Equal(payment, Assert.Single(me.Trash));
        Assert.Contains("速攻", source.Info.Abilities);
    }

    [Fact]
    public async Task 阿拉巴斯坦事件主要按原本力量且反击只加领袖()
    {
        var state = Scene();
        var target = AddCharacter(state.Players[1], "EB06-017");
        target.PowerModThisTurn = 5000;
        var ineligible = AddCharacter(state.Players[1], "EB06-024");
        ineligible.PowerModThisTurn = -4000;
        var prompts = new MockPromptService().QueueChoose(Id(target));
        var source = Card("ST37-016");
        await EffectRuntime.ResolvePlayedEvent(state, 0, source, EffectTrigger.EventMain, prompts);
        Assert.Equal(new[] { Id(target) }, prompts.ChooseHistory[0].choices);
        Assert.Contains(target, state.Players[1].Trash);
        await EffectRuntime.ResolvePlayedEvent(state, 0, source, EffectTrigger.EventCounter, new MockPromptService());
        Assert.Equal(3000, state.Players[0].Leader.PowerModThisBattle);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task 毒素先处理对方再可选KO己方并派发本萨姆的KO效果(bool fromLife)
    {
        var state = Scene("ST38-001");
        var me = state.Players[0];
        var own = AddCharacter(me, "ST38-010");
        var target = AddCharacter(state.Players[1], "EB06-017");
        var play = Card("ST38-011");
        me.Hand.AddRange([Card("ST38-013"), Card("EB06-017"), play]);
        var prompts = new MockPromptService().QueueChoose(Id(target)).QueueChoose(Id(own)).QueueChoose(Id(play));
        var source = Card("ST38-017");
        if (fromLife)
            await EffectRuntime.Resolve(state, 0, source, EffectTrigger.OnLifeRevealTrigger, prompts);
        else
            await EffectRuntime.ResolvePlayedEvent(state, 0, source, EffectTrigger.EventMain, prompts);
        Assert.Contains(target, state.Players[1].Trash);
        Assert.Contains(own, me.Trash);
        Assert.Contains(play, me.Characters);
        Assert.Equal(new[] { Id(play) }, prompts.ChooseHistory[2].choices);
    }

    [Theory]
    [InlineData(1, 5, false, 0)]
    [InlineData(2, 6, true, 2)]
    public async Task 杰姆按原本费用检查数量按当前费用KO且达到六张才弃牌(int highCost, int hand, bool ko, int discarded)
    {
        var state = Scene("ST38-001");
        var opponent = state.Players[1];
        var source = AddCharacter(state.Players[0], "ST38-013");
        var target = AddCharacter(opponent, "ST37-006");
        target.CostModThisTurn = -3;
        if (highCost == 2) AddCharacter(opponent, "ST37-006");
        opponent.Hand.AddRange(Enumerable.Range(0, hand).Select(_ => Card("EB06-017")));
        await EffectRuntime.Resolve(state, 0, source, EffectTrigger.OnEnterField, new MockPromptService().QueueChoose(Id(target)));
        Assert.Equal(ko, opponent.Trash.Contains(target));
        await EffectRuntime.Resolve(state, 0, source, EffectTrigger.OnKO, new MockPromptService());
        Assert.Equal(hand - discarded, opponent.Hand.Count);
    }

    [Fact]
    public async Task 新预组持续能力随附咚场面与废弃区变化()
    {
        var state = Scene();
        var me = state.Players[0];
        var zoro = AddCharacter(me, "ST37-008");
        var camel = AddCharacter(me, "ST37-014");
        foreach (var card in me.Characters)
            await EffectRuntime.Resolve(state, 0, card, EffectTrigger.OnEnterField, new MockPromptService());
        Assert.True(state.HasContinuousKeyword(camel, "阻挡者"));
        int before = state.CurrentPowerOf(0, zoro);
        AddDon(me, DonState.Attached).AttachedToCardId = zoro.Id;
        Assert.Equal(before + 2000, state.CurrentPowerOf(0, zoro));
        state.CurrentTurnPlayer = 1;
        Assert.Equal(before + 1000, state.CurrentPowerOf(0, zoro));
        var daz = AddCharacter(me, "ST38-009");
        await EffectRuntime.Resolve(state, 0, daz, EffectTrigger.OnEnterField, new MockPromptService());
        Assert.False(state.HasContinuousKeyword(camel, "阻挡者"));
        me.Trash.AddRange(me.Deck.Take(9).Select(card => Card(card.Info.Number)));
        Assert.False(state.HasContinuousKeyword(daz, "速攻"));
        me.Trash.Add(Card("ST38-014"));
        Assert.True(state.HasContinuousKeyword(daz, "速攻"));
        me.Characters.Remove(daz);
        Assert.True(state.HasContinuousKeyword(camel, "阻挡者"));
    }

    [Theory]
    [InlineData("ST37-002", EffectTrigger.OnKO, -4000, true)]
    [InlineData("ST37-003", EffectTrigger.OnEnterField, -4000, false)]
    public async Task 撒谎布按当前力量而山智按原本力量选择角色(string number, EffectTrigger trigger, int delta, bool removed)
    {
        var state = Scene();
        var target = AddCharacter(state.Players[1], "ST37-004");
        target.PowerModThisTurn = delta;
        await EffectRuntime.Resolve(state, 0, Card(number), trigger, new MockPromptService().QueueChoose(Id(target)));
        Assert.Equal(removed, state.Players[1].Trash.Contains(target));
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task 伊格拉姆支付自身放底才阻止对方效果KO(bool accept)
    {
        var state = Scene();
        var me = state.Players[0];
        var guard = AddCharacter(me, "ST37-009");
        var ally = AddCharacter(me, "ST37-004");
        var prompts = new MockPromptService().QueueConfirm(accept);
        await AtomicOps.KOByEffectAsync(state, 0, ally, prompts, 1);
        Assert.Equal(accept, me.Characters.Contains(ally));
        Assert.Equal(accept, me.Deck.Last() == guard);
        Assert.Equal(!accept, me.Trash.Contains(ally));
    }

    [Theory]
    [InlineData(EffectTrigger.OnEnterField, 0)]
    [InlineData(EffectTrigger.OnKO, 1)]
    public async Task 双指按所选顺序放回三张再抽一弃一(EffectTrigger trigger, int position)
    {
        var state = Scene("ST38-001");
        var me = state.Players[0];
        var top = me.Deck.Take(4).ToArray();
        var hand = Card("ST38-014");
        me.Hand.Add(hand);
        var prompts = new MockPromptService().QueueChoose(Id(top[2]), Id(top[1]), Id(top[0]))
            .QueueOption(position).QueueChoose(Id(hand));
        await EffectRuntime.Resolve(state, 0, Card("ST38-005"), trigger, prompts);
        Assert.Equal(position == 0 ? top[2] : top[3], Assert.Single(me.Hand));
        Assert.Contains(hand, me.Trash);
        if (position == 1) Assert.Equal(top.Take(3).Reverse(), me.Deck.TakeLast(3));
    }

    [Theory]
    [InlineData("ST38-006", "ST38-001", 5, 2)]
    [InlineData("ST38-006", "ST37-001", 3, 0)]
    [InlineData("ST38-007", "ST37-001", 4, 1)]
    [InlineData("ST38-007", "ST37-001", 5, 0)]
    public async Task 角色被KO时依领袖或手牌条件抽牌(string number, string leader, int hand, int draw)
    {
        var state = Scene(leader);
        var me = state.Players[0];
        me.Hand.AddRange(Enumerable.Range(0, hand).Select(_ => Card("ST38-014")));
        await EffectRuntime.Resolve(state, 0, Card(number), EffectTrigger.OnKO, new MockPromptService());
        Assert.Equal(hand + draw, me.Hand.Count);
    }

    [Fact]
    public async Task 贝布必须完整支付两张并按顺序放底且增益持续到对方回合结束()
    {
        var state = Scene("ST38-001");
        var me = state.Players[0];
        var mr4 = AddCharacter(me, "ST38-012");
        var first = Card("ST38-016");
        var second = Card("ST38-014");
        me.Trash.AddRange([first, second, Card("ST37-015")]);
        await EffectRuntime.Resolve(state, 0, mr4, EffectTrigger.ActivatedMain, new MockPromptService().QueueChoose(Id(first), Id(first)));
        Assert.Equal(3, me.Trash.Count);
        Assert.Empty(me.TurnOnceUsed);
        await EffectRuntime.Resolve(state, 0, mr4, EffectTrigger.ActivatedMain, new MockPromptService().QueueChoose(Id(second), Id(first)));
        Assert.Equal(new[] { second, first }, me.Deck.TakeLast(2));
        Assert.Single(me.TurnOnceUsed);
        TurnEngine.EnterEndPhase(state);
        Assert.Equal(8000, state.CurrentPowerOf(0, mr4));
        state.CurrentTurnPlayer = 1;
        TurnEngine.EnterEndPhase(state);
        Assert.Equal(6000, state.CurrentPowerOf(0, mr4));
    }
}
