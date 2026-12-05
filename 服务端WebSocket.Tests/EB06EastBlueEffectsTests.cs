using GrandUMI.Cards;
using GrandUMI.Effects;
using GrandUMI.Game;
using GrandUMI.Game.Validation;
using Xunit;

namespace GrandUMI.Tests;

public class EB06EastBlueEffectsTests
{
    private static CardInstance Card(string number) => new() { Info = CardDatabase.Get(number)! };
    private static CardInstance Sample(string name = "角色", int cost = 1, int power = 1000,
        string keyword = "东海", string property = "打", CardKind kind = CardKind.Character) => new()
    {
        Info = new CardInfo { Number = "TEST-001", Name = name, Cost = cost, Power = power,
            Property = property, Keywords = [keyword], Color = "红", Kind = kind }
    };
    private static (GameState state, PlayerState me, CardInstance card) Scene(string number, string leader = "EB06-001")
    {
        var state = TestScene.New(leader).Build();
        var me = state.Players[0];
        var card = Card(number);
        me.Characters.Add(card);
        me.Deck.AddRange(Enumerable.Range(0, 10).Select(_ => Sample()));
        return (state, me, card);
    }
    private static Task Resolve(GameState state, CardInstance card, EffectTrigger trigger, MockPromptService? prompts = null)
        => EffectRuntime.Resolve(state, 0, card, trigger, prompts ?? new MockPromptService());

    [Fact]
    public async Task 杰克斯仅登场七千红发且受攻击时修改原本力量()
    {
        var (s, me, card) = Scene("EB06-003", "OP09-001");
        var valid = Sample(power: 7000, keyword: "红发海盗团");
        me.Hand.AddRange([Sample(power: 7000), Sample(power: 6000, keyword: "红发海盗团"), valid]);
        var prompts = new MockPromptService();
        await Resolve(s, card, EffectTrigger.OnEnterField, prompts);
        Assert.Equal([valid.Id.ToString()], prompts.ChooseHistory[0].choices);
        Assert.Contains(valid, me.Characters);
        me.Leader.PowerModThisTurn = 1000;
        await Resolve(s, card, EffectTrigger.OnOppAttackDeclare);
        Assert.Empty(me.Hand);
        Assert.Equal(8000, s.CurrentPowerOf(0, me.Leader));
    }

    [Theory]
    [InlineData("EB06-009")]
    [InlineData("EB06-037")]
    public async Task 替代对方效果KO限一次且己方效果不会消耗次数(string number)
    {
        var (s, me, guard) = Scene(number);
        var ally = Sample();
        me.Characters.Add(ally);
        me.Hand.AddRange([Sample(), Sample(), Sample(), Sample()]);
        me.CostArea.AddRange([new DonCard { State = DonState.Active }, new DonCard { State = DonState.Rest }]);
        var first = Sample();
        me.Characters.Add(first);
        await AtomicOps.KOByEffectAsync(s, 0, first, new MockPromptService(), 0);
        Assert.Contains(first, me.Trash);
        await AtomicOps.KOByEffectAsync(s, 0, ally, new MockPromptService(), 1);
        Assert.Contains(ally, me.Characters);
        Assert.Contains(guard, me.Characters);
        Assert.Equal(number == "EB06-009" ? 2 : 4, me.Hand.Count);
        Assert.Equal(number == "EB06-037" ? 1 : 2, me.CostArea.Count);
        await AtomicOps.KOByEffectAsync(s, 0, guard, new MockPromptService(), 1);
        Assert.Contains(guard, me.Trash);
    }

    [Theory]
    [InlineData("EB06-009", true)]
    [InlineData("EB06-037", false)]
    public async Task 对方返手时只有佐罗可以替代(string number, bool prevent)
    {
        var (s, me, guard) = Scene(number);
        var ally = Sample();
        me.Characters.Add(ally);
        me.Hand.AddRange([Sample(), Sample()]);
        me.CostArea.Add(new DonCard { State = DonState.Active });
        var enemy = Card("ST03-009");
        s.Players[1].Characters.Add(enemy);
        var prompts = new MockPromptService().QueueChoose(ally.Id.ToString());
        await EffectRuntime.Resolve(s, 1, enemy, EffectTrigger.OnEnterField, prompts);
        Assert.Equal(prevent, me.Characters.Contains(ally));
        Assert.Equal(!prevent, me.Hand.Contains(ally));
        Assert.Contains(guard, me.Characters);
    }

    [Theory]
    [InlineData("EB06-009",4)]
    [InlineData("EB06-037",2)]
    public async Task 支付合格手牌后抽牌(string number, int draw)
    {
        var (s, me, card) = Scene(number);
        me.Hand.AddRange([Sample(keyword: "海军"), Sample()]);
        me.DonDeck.Add(new DonCard());
        await Resolve(s, card, EffectTrigger.OnEnterField);
        Assert.Equal(10 - draw, me.Deck.Count);
        Assert.Equal(number == "EB06-037" ? 1 : 2, me.Trash.Count);
        if (number == "EB06-037") Assert.Equal(DonState.Active, Assert.Single(me.CostArea).State);
    }

    [Fact]
    public async Task 克洛支付对方休息咚后只能发动一次且回合末可站起东海()
    {
        var (s, me, card) = Scene("EB06-016");
        var opp = s.Players[1];
        var target = Sample();
        opp.Characters.Add(target);
        opp.CostArea.AddRange([new DonCard { State = DonState.Rest }, new DonCard { State = DonState.Rest }]);
        me.CostArea.Add(new DonCard { State = DonState.Rest });
        await Resolve(s, card, EffectTrigger.ActivatedMain, new MockPromptService().QueueOption(1));
        await Resolve(s, card, EffectTrigger.ActivatedMain);
        Assert.Single(opp.CostArea.Where(d => d.AttachedToCardId == target.Id));
        Assert.Equal(DonState.Active, me.CostArea[0].State);
        card.IsTapped = true;
        await Resolve(s, card, EffectTrigger.OnMyTurnEnd);
        Assert.False(card.IsTapped);
    }

    [Theory]
    [InlineData("OP03-022",true)]
    [InlineData("EB06-001",false)]
    public async Task 阿龙仅速攻依赖鱼人领袖(string leader, bool rush)
    {
        var (s, me, card) = Scene("EB06-022", leader);
        var fish = Sample(keyword: "鱼人族");
        me.Deck[1] = fish;
        await Resolve(s, card, EffectTrigger.OnEnterField);
        Assert.Equal(7, me.Deck.Count);
        Assert.Contains(fish, me.Characters);
        Assert.Equal(rush, ActionValidator.HasKeyword(s, card, "速攻"));
    }

    [Fact]
    public async Task 嘉雅梅利检索舞台并将余牌按指定顺序置底()
    {
        var (s, me, card) = Scene("EB06-033");
        var stage = Sample(kind: CardKind.Stage);
        me.Deck[2] = stage;
        var rest = me.Deck.Take(5).Where(c => c != stage).Reverse().ToArray();
        var prompts = new MockPromptService().QueueChoose(stage.Id.ToString()).QueueChoose(rest.Select(c => c.Id.ToString()).ToArray());
        await Resolve(s, card, EffectTrigger.OnEnterField, prompts);
        Assert.Equal([stage.Id.ToString()], prompts.ChooseHistory[0].choices);
        Assert.Same(stage, Assert.Single(me.Hand));
        Assert.Equal(rest, me.Deck.TakeLast(4).ToArray());
    }

    [Fact]
    public async Task 撒谎布海盗团废弃自身并精准复活()
    {
        var (s, me, card) = Scene("EB06-042");
        var usopp = Sample("撒谎布");
        me.Trash.AddRange([Sample("撒谎布", power: 2000), Sample(), usopp]);
        await Resolve(s, card, EffectTrigger.ActivatedMain);
        Assert.Contains(card, me.Trash);
        Assert.Same(usopp, Assert.Single(me.Characters));
    }

    [Theory]
    [InlineData(0)]
    [InlineData(1)]
    public async Task 奈美的登场与回手分支互斥(int mode)
    {
        var (s, me, card) = Scene("EB06-045");
        me.Characters.AddRange(Enumerable.Range(0,4).Select(_ => Sample()));
        var first = Sample();
        var second = Sample();
        var nami = Sample("奈美");
        me.Trash.AddRange([first,second,nami,Sample(cost: 5, power: 3000)]);
        var prompts = new MockPromptService().QueueOption(mode);
        await Resolve(s, card, EffectTrigger.OnEnterField, prompts);
        if (mode == 0)
        {
            Assert.Equal([first.Id.ToString(),second.Id.ToString()], prompts.ChooseHistory[0].choices);
            Assert.Contains(first, me.Characters);
            Assert.Contains(second, me.Characters);
            Assert.Equal(5, me.Characters.Count);
            Assert.Empty(me.Hand);
        }
        else
        {
            Assert.Equal(new[] {first,second,nami}, me.Hand);
            Assert.DoesNotContain(first, me.Characters);
        }
    }

    [Theory]
    [InlineData("OP05-001",5,true)]
    [InlineData("OP05-001",6,false)]
    [InlineData("EB06-001",5,false)]
    public async Task 乌西亚诺生命触发核对双方生命与领袖且KO可加顶血(string leader, int lifeCount, bool play)
    {
        var (s, me, card) = Scene("EB06-052",leader);
        var top = me.Deck[0];
        await Resolve(s, card, EffectTrigger.OnKO);
        Assert.Same(top, me.LifeArea[0]);
        s.Players[1].LifeArea.AddRange(Enumerable.Range(0,lifeCount-1).Select(_ => Sample()));
        me.Characters.Remove(card);
        me.Trash.Add(card);
        await Resolve(s, card, EffectTrigger.OnLifeRevealTrigger);
        Assert.Equal(play, me.Characters.Contains(card));
    }

    [Fact]
    public async Task 米霍克公开三张不弃牌且生命触发区分属性费用()
    {
        var (s, me, card) = Scene("EB06-055");
        me.Hand.AddRange([Card("EB06-052"), Card("EB06-052"), Card("EB06-055")]);
        await Resolve(s, card, EffectTrigger.OnEnterField);
        Assert.Equal(6, me.Hand.Count);
        var opp = s.Players[1];
        var slash = Sample(cost:7, property:"斩");
        var cheap = Sample(cost:5);
        opp.Characters.AddRange([Sample(cost:6),Sample(cost:8,property:"斩"),slash,cheap]);
        var prompts = new MockPromptService();
        await Resolve(s, card, EffectTrigger.OnLifeRevealTrigger,prompts);
        Assert.Equal([slash.Id.ToString(),cheap.Id.ToString()],prompts.ChooseHistory[0].choices);
        Assert.Contains(slash,opp.Trash);
    }

    [Theory]
    [InlineData("EB06-001",0,true)]
    [InlineData("OP05-001",3,true)]
    [InlineData("OP09-001",0,false)]
    public async Task 龙赋予休息咚后可独立弃置对方顶血(string leader,int count,bool trash)
    {
        var (s, me, card) = Scene("EB06-058",leader);
        me.CostArea.AddRange(Enumerable.Range(0,4).Select(_ => new DonCard { State = DonState.Rest }));
        var life = Sample();
        s.Players[1].LifeArea.Add(life);
        await Resolve(s,card,EffectTrigger.OnEnterField,new MockPromptService().QueueOption(count).QueueConfirm(true));
        Assert.Equal(count,me.CostArea.Count(d => d.AttachedToCardId == me.Leader.Id));
        Assert.Equal(trash,s.Players[1].Trash.Contains(life));
    }
}
