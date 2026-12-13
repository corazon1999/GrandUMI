using GrandUMI.Cards;
using GrandUMI.Effects;
using GrandUMI.Game;
using GrandUMI.Game.PhaseFlow;
using GrandUMI.Game.Validation;
using Xunit;

namespace GrandUMI.Tests;

public sealed class LatestFeedback20261214Tests
{
    private static CardInstance Card(string number) => new() { Info = CardDatabase.Get(number)! };

    private static async Task SuppressEnter(GameState s)
    {
        s.Players[1].Hand.Add(Card("OP15-003"));
        await EffectRuntime.Resolve(s, 1, s.Players[1].Leader, EffectTrigger.ActivatedMain, new MockPromptService());
    }

    [Fact]
    public async Task 红发检索不加手时也可以自选沉底顺序()
    {
        var s = TestScene.New().MyDeckTop("OP17-032", "OP17-033", "OP15-003", "OP15-009", "OP15-119", "OP17-039").Build();
        var me = s.Players[0];
        var deck = me.Deck.ToArray();
        var prompts = new MockPromptService().QueueChooseEmpty().QueueChoose(deck[4].Id.ToString(), deck[1].Id.ToString());
        await EffectRuntime.Resolve(s, 0, Card("OP17-037"), EffectTrigger.EventMain, prompts);
        Assert.Empty(me.Hand);
        Assert.Equal(new[] { deck[5], deck[4], deck[1], deck[0], deck[2], deck[3] }, me.Deck);
    }

    [Fact]
    public async Task 尼卡支付十咚后自选其他角色沉底顺序()
    {
        var s = TestScene.New().MyActiveDon(10).MyCharacter("OP05-119")
            .MyCharacter("OP15-003").MyCharacter("OP15-003").MyDeckTop("OP15-009").Build();
        var me = s.Players[0];
        var cards = me.Characters.ToArray();
        var prompts = new MockPromptService().QueueChoose(me.CostArea.Select(d => d.Id.ToString()).ToArray())
            .QueueChoose(cards[2].Id.ToString(), cards[1].Id.ToString());
        await EffectRuntime.Resolve(s, 0, cards[0], EffectTrigger.OnEnterField, prompts);
        Assert.True(s.ExtraTurnPending);
        Assert.Empty(me.CostArea);
        Assert.Same(cards[0], Assert.Single(me.Characters));
        Assert.Equal(cards.Skip(1).Reverse(), me.Deck.Skip(1));
    }

    [Fact]
    public async Task 非洛克斯领袖参战不触发弃牌加攻但登场仍抽牌()
    {
        var s = TestScene.New("OP03-040").MyCharacter("OP17-040").MyDeckTop("OP15-003", "OP15-009").Build();
        var me = s.Players[0];
        var prompts = new MockPromptService();
        await EffectRuntime.Resolve(s, 0, me.Characters[0], EffectTrigger.OnEnterField, prompts);
        s.CurrentBattle = new BattleContext { AttackerPlayerIndex = 1, DefenderPlayerIndex = 0,
            AttackerCardId = s.Players[1].Leader.Id, TargetIsLeader = true };
        await EffectRuntime.Resolve(s, 0, me.Characters[0], EffectTrigger.OnLeaderBattle, prompts);
        Assert.Single(me.Hand);
        Assert.Empty(prompts.ChooseHistory);
        Assert.Equal(0, me.Leader.PowerModThisBattle);
    }

    [Fact]
    public async Task 邦妮领袖零生命时和平主义者获得阻挡者()
    {
        var s = TestScene.New("OP13-100").MyCharacter("EB04-056").Build();
        var card = s.Players[0].Characters[0];
        await EffectRuntime.Resolve(s, 0, card, EffectTrigger.OnEnterField, new MockPromptService());
        Assert.True(ActionValidator.HasKeyword(s, card, "阻挡者"));
        s.Players[0].LifeArea.Add(Card("OP15-003"));
        Assert.False(ActionValidator.HasKeyword(s, card, "阻挡者"));
    }

    [Fact]
    public async Task 奥尔比亚不能给同名罗宾角色加攻()
    {
        var s = TestScene.New("OP09-062").MyCharacter("OP18-031").Build();
        var me = s.Players[0];
        var prompts = new MockPromptService().QueueChoose(me.Leader.Id.ToString());
        await EffectRuntime.Resolve(s, 0, Card("OP09-106"), EffectTrigger.OnEnterField, prompts);
        Assert.Equal(me.Leader.Id.ToString(), Assert.Single(Assert.Single(prompts.ChooseHistory).choices));
        Assert.Equal(3000, me.Leader.PowerModThisTurn);
        Assert.Equal(0, me.Characters[0].PowerModThisTurn);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task 迷你梅利二号抽牌后可放弃追加咚(bool accept)
    {
        var s = TestScene.New().MyDeckTop("OP15-003", "OP15-009").Build();
        var me = s.Players[0];
        me.DonDeck.Add(new DonCard());
        await EffectRuntime.Resolve(s, 0, Card("OP18-078"), EffectTrigger.OnEnterField,
            new MockPromptService().QueueConfirm(accept));
        Assert.Single(me.Hand);
        if (accept) Assert.Equal(DonState.Rest, Assert.Single(me.CostArea).State);
        else Assert.Single(me.DonDeck);
    }

    [Theory]
    [InlineData(EffectTrigger.OnOppEventPlayed, "owner")]
    [InlineData(EffectTrigger.OnOppBlocker, "blockerOwner")]
    public async Task 路飞可放弃公开生命且后续仍能发动(EffectTrigger trigger, string key)
    {
        var s = TestScene.New().MyCharacter("OP15-119").Build();
        var me = s.Players[0];
        var life = Card("OP15-119");
        me.LifeArea.Add(life);
        var prompts = new MockPromptService().QueueConfirm(false).QueueConfirm(true);
        var payload = new Dictionary<string, object?> { [key] = 1 };
        await EffectRuntime.Resolve(s, 0, me.Characters[0], trigger, prompts, payload);
        Assert.Equal(0, me.Characters[0].PowerModThisTurn);
        await EffectRuntime.Resolve(s, 0, me.Characters[0], trigger, prompts, payload);
        Assert.Equal(life.Info.Cost * 1000, me.Characters[0].PowerModThisTurn);
        Assert.Same(life, Assert.Single(me.LifeArea));
    }

    [Theory]
    [InlineData(0)]
    [InlineData(1)]
    public async Task 提奇离场后仍无效对方领袖和角色至回合结束(int owner)
    {
        var s = TestScene.New().Build();
        s.CurrentTurnPlayer = owner;
        var me = s.Players[owner];
        var opp = s.Players[1 - owner];
        var teach = Card("P-100");
        me.Characters.Add(teach);
        opp.Characters.Add(Card("OP15-119"));
        await EffectRuntime.Resolve(s, owner, teach, EffectTrigger.OnAttackDeclare, new MockPromptService());
        Assert.True(s.IsContinuouslyNullified(opp.Leader));
        AtomicOps.ReturnFieldToDeckBottom(s, owner, teach);
        Assert.True(s.IsContinuouslyNullified(opp.Leader));
        Assert.True(s.IsContinuouslyNullified(opp.Characters[0]));
        Assert.False(s.IsContinuouslyNullified(me.Leader));
        s.TurnCount++;
        Assert.False(s.IsContinuouslyNullified(opp.Leader));
        Assert.False(s.IsContinuouslyNullified(opp.Characters[0]));
    }

    [Theory]
    [InlineData(0, true)]
    [InlineData(1, true)]
    [InlineData(2, true)]
    [InlineData(0, false)]
    [InlineData(1, false)]
    [InlineData(2, false)]
    public async Task 小八按被KO前的附咚数决定是否抽牌(int count, bool battle)
    {
        var s = TestScene.New().MyCharacter("OP14-051").MyDeckTop("OP15-003", "OP15-009").Build();
        var me = s.Players[0];
        var card = me.Characters[0];
        for (int i = 0; i < count; i++)
            me.CostArea.Add(new DonCard { State = DonState.Attached, AttachedToCardId = card.Id });
        if (battle)
        {
            s.KOReason = "battle";
            await BattleEngine.KOCardAsync(s, 0, card, new MockPromptService());
        }
        else await AtomicOps.KOByEffectAsync(s, 0, card, new MockPromptService(), 1);
        Assert.Contains(card, me.Trash);
        Assert.Equal(count >= 2 ? 1 : 0, me.Hand.Count);
    }

    [Theory]
    [InlineData("OP05-001", 3)]
    [InlineData("OP03-040", 0)]
    public async Task 克尔拉仅在革命军领袖下加费(string leader, int bonus)
    {
        var s = TestScene.New(leader).MyCharacter("OP13-081").Build();
        var card = s.Players[0].Characters[0];
        await EffectRuntime.Resolve(s, 0, card, EffectTrigger.OnEnterField, new MockPromptService());
        Assert.Equal(card.Info.Cost + bonus, s.CurrentCostOf(0, card));
    }

    [Fact]
    public async Task 圣胡安恶狼被封登场仍有阻挡和动态费用()
    {
        var s = TestScene.New("OP09-081", "OP09-081").MyCharacter("ST27-004").MyHandAdd("OP15-003").Build();
        var me = s.Players[0];
        var card = me.Characters[0];
        await SuppressEnter(s);
        await EffectRuntime.Resolve(s, 0, card, EffectTrigger.OnEnterField, new MockPromptService());
        Assert.Single(me.Hand);
        Assert.True(ActionValidator.HasKeyword(s, card, "阻挡者"));
        for (int i = 0; i <= 8; i++)
        {
            Assert.Equal(card.Info.Cost + i / 4, s.CurrentCostOf(0, card));
            me.Trash.Add(Card("OP15-003"));
        }
    }

    [Fact]
    public async Task 封锁登场不影响黑路飞废弃区门槛和领袖原本力量()
    {
        var s = TestScene.New("OP03-040", "OP09-081").MyCharacter("OP15-092").Build();
        var me = s.Players[0];
        var card = me.Characters[0];
        await SuppressEnter(s);
        await EffectRuntime.Resolve(s, 0, card, EffectTrigger.OnEnterField, new MockPromptService());
        Assert.False(EffectRuntime.HasEffectForTrigger(card, EffectTrigger.OnEnterField));
        Assert.Equal(card.Info.Cost, s.CurrentCostOf(0, card));
        me.Trash.AddRange(Enumerable.Range(0, 14).Select(_ => Card("OP15-003")));
        Assert.Equal(card.Info.Cost + 10, s.CurrentCostOf(0, card));
        Assert.Equal(9000, s.OriginalPowerOf(0, card));
        me.Trash.AddRange(Enumerable.Range(0, 6).Select(_ => Card("OP15-003")));
        s.CurrentTurnPlayer = 1;
        Assert.Equal(7000, s.OriginalPowerOf(0, me.Leader));
        AtomicOps.ReturnFieldToDeckBottom(s, 0, card);
        Assert.Equal(me.Leader.Info.Power, s.OriginalPowerOf(0, me.Leader));
    }

    [Fact]
    public async Task 封锁登场不影响弗兰介附咚后的速攻()
    {
        var s = TestScene.New("OP03-040", "OP09-081").MyCharacter("OP05-070").MyActiveDon(7).Build();
        var me = s.Players[0];
        var card = me.Characters[0];
        await SuppressEnter(s);
        await EffectRuntime.Resolve(s, 0, card, EffectTrigger.OnEnterField, new MockPromptService());
        Assert.False(EffectRuntime.HasEffectForTrigger(card, EffectTrigger.OnEnterField));
        Assert.False(ActionValidator.HasKeyword(s, card, "速攻"));
        me.CostArea.Add(new DonCard { State = DonState.Attached, AttachedToCardId = card.Id });
        Assert.True(ActionValidator.HasKeyword(s, card, "速攻"));
    }

    [Fact]
    public async Task 封锁登场阻止玛兹圣弃牌但仍获得阻挡和离场保护()
    {
        var s = TestScene.New("OP13-079", "OP09-081").MyCharacter("OP13-091").MyHandAdd("OP15-003").Build();
        var me = s.Players[0];
        var card = me.Characters[0];
        me.Trash.AddRange(Enumerable.Range(0, 7).Select(_ => Card("OP15-003")));
        await SuppressEnter(s);
        await EffectRuntime.Resolve(s, 0, card, EffectTrigger.OnEnterField, new MockPromptService());
        Assert.Single(me.Hand);
        Assert.True(ActionValidator.HasKeyword(s, card, "阻挡者"));
        Assert.True(s.IsLeaveGuarded(card, "effect"));
        me.Trash.RemoveAt(0);
        Assert.False(ActionValidator.HasKeyword(s, card, "阻挡者"));
        Assert.False(s.IsLeaveGuarded(card, "effect"));
    }

    [Theory]
    [InlineData(0, 1, "effect", true)]
    [InlineData(1, 0, "effect", false)]
    [InlineData(1, 1, "block", false)]
    public async Task 加尔迪诺按横置来源判断对方效果(int turn, int actingSide, string reason, bool draw)
    {
        var s = TestScene.New().MyCharacter("PRB02-009").MyDeckTop("OP15-003", "OP15-009", "OP15-119").Build();
        s.CurrentTurnPlayer = turn;
        var me = s.Players[0];
        var card = me.Characters[0];
        card.IsTapped = true;
        await EffectRuntime.Resolve(s, 0, card, EffectTrigger.OnCharRested, new MockPromptService(),
            new() { ["restedCardId"] = card.Id.ToString(), ["actingSide"] = actingSide, ["reason"] = reason });
        Assert.Equal(draw, me.Trash.Contains(card));
        Assert.Equal(draw ? 2 : 0, me.Hand.Count);
    }

    [Fact]
    public async Task 磁气弦生命触发横置加尔迪诺时能选择废弃抽二()
    {
        var s = TestScene.New().MyCharacter("PRB02-009").MyDeckTop("OP15-003", "OP15-009", "OP15-119").Build();
        var me = s.Players[0];
        var card = me.Characters[0];
        s.Players[1].LifeArea.Add(Card("OP01-058"));
        var prompts = new MockPromptService().QueueLifeTrigger(true).QueueChoose(card.Id.ToString()).QueueConfirm(true);
        await LifeRevealManager.DealDamageToLeader(s, prompts, 1, 1);
        Assert.Contains(card, me.Trash);
        Assert.Equal(2, me.Hand.Count);
    }

    [Fact]
    public async Task 愿幸运与你同在可以丢弃原巴洛克工作室的克洛克达尔()
    {
        var s = TestScene.New().MyActiveDon(1).MyHandAdd("OP16-045")
            .MyDeckTop("OP15-003", "OP15-009", "OP15-119").Build();
        var me = s.Players[0];
        var cost = me.Hand[0];
        await EffectRuntime.Resolve(s, 0, Card("OP18-059"), EffectTrigger.EventMain, new MockPromptService());
        Assert.Contains(cost, me.Trash);
        Assert.Equal(2, me.Hand.Count);
    }
}
