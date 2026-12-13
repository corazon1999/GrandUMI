using GrandUMI.Cards;
using GrandUMI.Effects;
using GrandUMI.Game;
using GrandUMI.Game.Validation;
using Xunit;

namespace GrandUMI.Tests;

public class StaticEffectSeparationTests
{
    private static CardInstance Card(string n) => new() { Info = CardDatabase.Get(n)! };
    private static async Task<GameState> Game(bool locked, string leader = "OP09-061")
    {
        var s = TestScene.New(leader, "OP09-081").MyActiveDon(10).Build();
        s.CurrentTurnPlayer = 1;
        if (locked)
        {
            s.Players[1].Hand.Add(Card("EB02-046"));
            await EffectRuntime.Resolve(s, 1, s.Players[1].Leader, EffectTrigger.ActivatedMain, new MockPromptService());
        }
        else s.Players[1].Trash.Add(Card("EB02-046"));
        s.CurrentTurnPlayer = 0;
        return s;
    }
    // 验证每张卡的一组关键规则值，同时比较四组场景的封锁前后行为。
    // 常规字段依次为登记数、关键词、费用、力量。另列友方增益及离场保护等定向结果。
    [Theory]
    [InlineData("OP01-051", 4, "限定攻击对象=True")]
    [InlineData("OP03-004", 2, "2|速攻|3|6000")]
    [InlineData("OP05-003", 1, "1|速攻|3|4000")]
    [InlineData("OP05-062", 1, "1|阻挡者|1|1000")]
    [InlineData("OP05-086", 1, "1|阻挡者|1|1000")]
    [InlineData("OP06-002", 2, "1|流放|4|7000")]
    [InlineData("OP06-010", 1, "1|阻挡者|6|7000")]
    [InlineData("OP06-054", 1, "1|阻挡者|2|4000")]
    [InlineData("OP06-067", 4, "2|阻挡者|4|8000")]
    [InlineData("OP06-072", 4, "1|阻挡者|1|2000")]
    [InlineData("OP06-088", 1, "1||3|6000")]
    [InlineData("OP06-113", 4, "1|阻挡者|1|3000")]
    [InlineData("OP07-023", 4, "1|阻挡者|4|8000")]
    [InlineData("OP07-029", 1, "1|阻挡者|6|7000")]
    [InlineData("OP07-030", 4, "1|阻挡者|2|2000")]
    [InlineData("OP08-013", 2, "1|速攻|3|6000")]
    [InlineData("OP08-093", 2, "1||6|8000")]
    [InlineData("OP08-114", 4, "2||4|9000")]
    [InlineData("OP09-017", 4, "1|速攻|4|6000")]
    [InlineData("OP10-053", 4, "1|阻挡者|1|3000")]
    [InlineData("OP10-094", 2, "1|双重攻击|4|8000")]
    [InlineData("OP10-108", 4, "1|阻挡者|1|3000")]
    [InlineData("OP11-027", 4, "登场回合可攻击角色=True")]
    [InlineData("OP11-057", 1, "1|阻挡者|1|1000")]
    [InlineData("OP11-065", 4, "1|阻挡者|1|3000")]
    [InlineData("OP11-096", 1, "1|阻挡者|1|1000")]
    [InlineData("OP12-066", 4, "1|阻挡者|1|3000")]
    [InlineData("OP12-093", 1, "1||8|5000")]
    [InlineData("OP13-009", 4, "1|双重攻击|1|4000")]
    [InlineData("OP13-112", 2, "1|阻挡者|1|3000")]
    [InlineData("OP14-011", 2, "1|阻挡者|2|4000")]
    [InlineData("OP14-086", 1, "2||7|7000")]
    [InlineData("OP15-006", 4, "1||4|8000")]
    [InlineData("OP15-050", 4, "1||3|8000")]
    [InlineData("OP15-068", 4, "1|阻挡者|1|3000")]
    [InlineData("P-001", 2, "1|速攻|6|9000")]
    [InlineData("P-003", 2, "1|双重攻击|3|6000")]
    [InlineData("P-004", 2, "1|阻挡者|4|7000")]
    [InlineData("P-006", 2, "1||3|7000")]
    [InlineData("P-027", 4, "友方力量=4000")]
    [InlineData("P-032", 4, "对方费用=4")]
    [InlineData("P-034", 2, "1||3|8000")]
    [InlineData("P-039", 2, "1|流放|5|10000")]
    [InlineData("P-050", 2, "1|阻挡者|3|8000")]
    [InlineData("P-066", 1, "1||4|6000")]
    [InlineData("P-078", 4, "1||4|8000")]
    [InlineData("P-104", 4, "效果离场保护=True")]
    [InlineData("P-113", 3, "2|阻挡者|4|6000")]
    [InlineData("ST01-004", 2, "1|速攻|2|6000")]
    [InlineData("ST01-013", 2, "1||3|8000")]
    [InlineData("ST02-003", 4, "1||2|7000")]
    [InlineData("ST02-014", 4, "领航力量=6000")]
    [InlineData("ST05-010", 4, "1||7|11000")]
    [InlineData("ST06-004", 4, "2|双重攻击|5|9000")]
    [InlineData("ST09-005", 2, "1|双重攻击|7|9000")]
    [InlineData("ST14-009", 3, "1||5|8000")]
    [InlineData("ST14-012", 4, "1|速攻|8|12000")]
    [InlineData("ST15-005", 1, "1|速攻|5|6000")]
    [InlineData("ST16-003", 4, "1||3|8000")]
    [InlineData("ST21-002", 3, "1||2|5000")]
    [InlineData("ST21-011", 3, "1||3|5000")]
    [InlineData("ST29-003", 1, "1||4|6000")]
    [InlineData("OP15-092", 1, "4||17|9000")]
    [InlineData("ST27-004", 1, "1||4|6000")]
    [InlineData("OP05-070", 1, "1||5|4000")]
    public async Task 登场封锁对照(string id, int group, string expected)
    {
        var list = new List<string>();
        // 登场、贴咚、对方回合、满足指定的资源或战斗条件。
        _ = TestScene.New().Build(); Assert.Equal(CardKind.Character, Card(id).Info.Kind);
        foreach (bool locked in new[] { false, true })
        {
            var (leader, other, trash) = Card(id).Info.Color switch
            {
                "紫" => ("OP01-091", "EB01-032", "OP01-093 OP01-099 OP01-100"),
                "红" => ("OP01-001", "EB01-002", "EB01-004 EB01-005 EB02-003"),
                "黑" => ("OP02-093", "EB02-044", "EB02-046 EB04-047 EB05-045"),
                "绿" => ("OP01-031", "EB01-018", "OP01-033 OP01-036 OP01-037"),
                "蓝" => ("OP01-060", "EB01-022", "EB02-025 EB05-025 OP01-064"),
                "黄" => ("OP03-099", "EB03-059", "EB01-058 EB03-051 EB03-056"),
                _ => throw new InvalidOperationException($"未配置 {id} 的同色测试领航")
            };
            leader = id switch
            {
                "OP06-010" => "OP06-001",
                "OP06-072" => "OP06-042",
                "OP06-088" => "EB01-040",
                "OP07-029" or "ST02-014" => "OP07-019",
                "OP09-017" => "ST10-003",
                "OP11-027" => "OP11-022",
                "OP12-093" => "OP05-001",
                "ST15-005" => "OP02-001",
                "ST16-003" => "ST11-001",
                _ => leader
            };
            var s = await Game(locked, leader);
            var me = s.Players[0];
            var c = Card(id);
            me.Hand.Add(c);
            me.Trash.AddRange(Enumerable.Range(0, 10).Select(i => Card(trash.Split(" ")[i % 3])));
            me.Characters.Add(Card(other));
            await AtomicOps.PlayFromHandFree(s, 0, c);
            await EffectRuntime.DrainPendingEnterFields(s, new MockPromptService());
            Assert.Contains(c, me.Characters);
            var count = s.ContinuousEffects.Count(e => e.SourceCardId.StartsWith(c.Id.ToString()));
            Assert.True(count > 0, $"{id} 在封锁={locked} 时丢失持续登记");
            string Measure()
            {
                var tags = new[] { "阻挡者", "速攻", "双重攻击", "可攻击活跃", "流放" }.Where(k => ActionValidator.HasKeyword(s, c, k));
                return $"{count}|{string.Join(',', tags)}|{s.CurrentCostOf(0, c)}|{s.CurrentPowerOf(0, c)}";
            }
            list.Add(Measure());
            foreach (var d in me.CostArea.Take(2))
            {
                d.AttachedToCardId = c.Id;
                d.State = DonState.Attached;
            }
            list.Add(Measure());
            s.CurrentTurnPlayer = 1;
            list.Add(Measure());
            s.CurrentTurnPlayer = new[] { "OP01-051", "P-027", "ST05-010" }.Contains(id) ? 1 : 0;
            var opp = s.Players[1];
            var foe = Card("EB02-042");
            opp.Characters.Add(foe);
            opp.CostArea.AddRange(Enumerable.Range(0, 10).Select(_ => new DonCard { State = DonState.Active }));
            opp.LifeArea.Add(Card("EB04-047"));
            foreach (var d in me.CostArea.Skip(2)) d.State = DonState.Rest;
            var ally = id switch
            {
                "OP06-113" => "OP06-102",
                "OP07-030" => "OP06-025",
                "OP10-053" => "OP10-044",
                "OP10-108" => "OP10-101",
                "OP11-065" => "EB03-032",
                "OP13-009" => "OP02-005",
                "OP15-050" => "OP15-043",
                "P-078" => "OP09-023",
                "ST14-012" => "OP02-121",
                _ => trash.Split(' ')[0]
            };
            var friend = Card(ally);
            friend.IsTapped = true;
            me.Characters.Add(friend);
            if (id == "OP09-017") foreach (var d in me.CostArea.Skip(2).Take(2))
            {
                d.State = DonState.Attached;
                d.AttachedToCardId = me.Leader.Id;
            }
            if (id == "OP06-072" || id == "OP15-068") me.CostArea.RemoveRange(6, 4);
            if (id == "OP12-066" || id == "OP15-006") me.Trash.AddRange(Enumerable.Range(0, 4).Select(_ => Card(id == "OP12-066" ? "EB01-038" : "EB01-009")));
            if (id == "P-078")
            {
                var z = Card("OP09-024");
                z.IsTapped = true;
                me.Characters.Add(z);
            }
            if (id == "ST06-004") foe.CostModThisTurn = -foe.Info.Cost;
            if (id == "ST05-010") s.CurrentBattle = new BattleContext { AttackerPlayerIndex = 1, DefenderPlayerIndex = 0, AttackerCardId = foe.Id, TargetCardId = c.Id };
            if (id == "OP01-051" || id == "ST02-014" || id == "ST05-010") c.IsTapped = true;
            list.Add(id switch
            {
                "OP01-051" => "限定攻击对象=" + ActionValidator.HasKeyword(s, c, "仅可攻击角色：尤斯塔斯·基德"),
                "OP11-027" => "登场回合可攻击角色=" + ActionValidator.HasKeyword(s, c, "登场回合可攻击角色"),
                "P-027" => "友方力量=" + s.CurrentPowerOf(0, friend),
                "P-032" => "对方费用=" + s.CurrentCostOf(1, foe),
                "P-104" => "效果离场保护=" + s.IsLeaveGuarded(c, "effect"),
                "ST02-014" => "领航力量=" + s.CurrentPowerOf(0, me.Leader),
                _ => Measure()
            });
        }
        Assert.Equal(expected, list[group - 1]);
        for (int i = 0; i < 4; i++) Assert.True(list[i] == list[i + 4], $"{id} 组{i + 1} 封锁前 {list[i]}，封锁后 {list[i + 4]}");
    }

    [Fact]
    public async Task 离场保护与己方尼卡联动()
    {
        foreach (string id in new[] { "OP13-091", "P-104" })
            foreach (int delta in new[] { 0, 1 })
            {
                int trash = id == "P-104" ? 6 : 6 + delta;
                var s = await Game(false);
                var me = s.Players[0];
                var protectedCard = Card(id);
                if (id == "P-104") s.Players[1].CostArea.AddRange(Enumerable.Range(0, 9 + delta).Select(_ => new DonCard { State = DonState.Active }));
                var luffy = Card("OP05-119");
                me.Trash.AddRange(Enumerable.Range(0, trash).Select(i => Card(i % 2 == 0 ? "EB02-046" : "OP01-093")));
                me.Characters.Add(protectedCard);
                await EffectRuntime.Resolve(s, 0, protectedCard, EffectTrigger.OnEnterField, new MockPromptService());
                me.Characters.Add(luffy);
                await EffectRuntime.Resolve(s, 0, luffy, EffectTrigger.OnEnterField, new MockPromptService());
                Assert.True(s.ExtraTurnPending);
                Assert.DoesNotContain(protectedCard, me.Characters);
                Assert.Contains(protectedCard, me.Deck);
            }
    }

    [Fact]
    public async Task 机器人决策队列忙后恢复()
    {
        _ = TestScene.New().Build();
        string deck = "OP15-001\n" + string.Join('\n', Enumerable.Repeat("OP15-003", 20));
        var e = new GameEngine("review", ("a", "a", deck), ("b", "b", deck), 0, 1);
        var r = new GameRoomManager.RoomEntry { RoomId = "review", Engine = e, PlayerAccounts = ["a", "b"], PlayerSessionIds = ["a", "b"], PlayerDisplayNames = ["a", "b"] };
        while (r.ActionQueue.Writer.TryWrite(new GameRoomManager.RoomWork("模拟占位", 0, () => Task.CompletedTask))) { }
        BotDriver.OnBotMessage(r);
        await Task.Delay(750);
        Assert.True(r.ActionQueue.Reader.TryRead(out _));
        using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        for (var i = 0; i < 255; i++) await r.ActionQueue.Reader.ReadAsync(deadline.Token);
        var decision = await r.ActionQueue.Reader.ReadAsync(deadline.Token);
        Assert.Equal("BotDecision", decision.Name);
        Assert.False(r.ActionQueue.Reader.TryRead(out _));
        r.ActionQueue.Writer.TryComplete();
    }
}