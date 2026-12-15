using System.Text.Json;
using System.Text.Json.Nodes;
using GrandUMI.Game;
using GrandUMI.Game.Snapshot;
using GrandUMI.Persistence;
using GrandUMI.Effects.Rules;
using Xunit;

namespace GrandUMI.Tests;

[Collection("匹配身份隔离")]
public sealed class ReplayForkTests
{
    private static JsonObject Frame(bool defense)
    {
        TestScene.New();
        var deck = "ST01-001\n"+string.Join('\n',Enumerable.Repeat("ST01-002",50));
        var engine = new GameEngine("本地录像",("s1","甲",deck),("s2","乙",deck),0,17);
        var s = engine.State;
        s.SuppressExternalProfileLookups = true;
        s.TurnCount = 4;
        s.Tick = 55;
        s.OpeningStage = OpeningStage.Playing;
        s.CurrentTurnPlayer = defense ? 1 : 0;
        s.Phase = defense ? Phase.BattleCounter : Phase.Main;
        foreach (var p in s.Players)
        {
            p.MulliganDone = true;
            p.HasReDraw = false;
            var card = p.Deck[0];
            p.Deck.RemoveAt(0);
            card.TurnPlayed = 1;
            p.Characters.Add(card);
            foreach (var don in p.DonDeck.Take(4))
            {
                don.State = DonState.Active;
                p.CostArea.Add(don);
            }
            p.DonDeck.RemoveRange(0,4);
        }
        if (defense)
        {
            s.Players[1].Leader.IsTapped = true;
            s.CurrentBattle = new BattleContext { AttackerPlayerIndex=1, DefenderPlayerIndex=0,
                AttackerCardId=s.Players[1].Leader.Id,TargetIsLeader=true,AttackerBattleBonus=1000 };
        }
        return JsonSerializer.SerializeToNode(StateSnapshotBuilder.Build(s,0))!.AsObject();
    }

    private static CloudReplayLoadResult Replay(JsonObject frame, bool shared=false, bool ended=true) =>
        new("abcdefgh",shared,"masked",JsonSerializer.SerializeToElement(new {
            snapshots = new object[] { frame, new { tick=56, isGameOver=ended, replayHands="不可读取的终局暗牌" } }
        }));

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task 本人录像按可见区重建且模拟分支可分析回退和存档(bool defense)
    {
        var frame = Frame(defense);
        var rules = CardRulesetManager.Current;
        var fork = ReplayFork.Read(Replay(frame),55,rules,9);
        frame["opponent"]!["handCardNumbers"] = new JsonArray("未公开");
        var other = ReplayFork.Read(Replay(frame),55,rules,9);
        Assert.Equal(fork.SecondDeck,other.SecondDeck);
        Assert.DoesNotContain("未公开",JsonSerializer.Serialize(other.Position));
        var game = new PracticeGame(fork.FirstDeck,fork.SecondDeck,0,rules,9,fork.Position);
        PracticeGame? copy = null;
        try
        {
            await game.StartAsync();
            var start = game.Snapshot();
            Assert.Equal(0,game.Seat);
            Assert.Equal((string?)frame["phase"],(string?)start["phase"]);
            Assert.Equal(55,(int)start["practice"]!["forkTick"]!);
            foreach (var key in new[] {"handCardNumbers","deckCount","costActive","lifeCount","leaderNumber"})
                Assert.Equal(frame["my"]![key]!.ToJsonString(),start["my"]![key]!.ToJsonString());
            Assert.Empty(start["opponent"]!["handCardNumbers"]!.AsArray());
            await game.ControlAsync((int)start["tick"]!,"analyze",0);
            var analysis = game.Snapshot();
            var lines = analysis["practice"]!["analysis"]!.AsArray();
            Assert.NotEmpty(lines);
            Assert.DoesNotContain("handIndex",lines.ToJsonString());
            Assert.DoesNotContain("未公开",lines.ToJsonString());
            Assert.Equal(0,(int)analysis["practice"]!["step"]!);
            await game.ControlAsync((int)analysis["tick"]!,"tryLine",0);
            var next = game.Snapshot();
            Assert.Null(next["practice"]!["analysis"]);
            Assert.Equal(1,(int)next["practice"]!["step"]!);
            await Assert.ThrowsAsync<ArgumentException>(() => game.ControlAsync((int)next["tick"]!,"tryLine",0));
            var saved = JsonSerializer.Deserialize<PracticeGame.Archive>(JsonSerializer.Serialize(game.Save((int)next["tick"]!)))!;
            copy = PracticeGame.FromArchive(saved,rules);
            await copy.RestoreAsync(saved);
            Assert.Equal(1,(int)copy.Snapshot()["practice"]!["step"]!);
            await game.RewindAsync(0);
            var root = game.Snapshot();
            Assert.Equal(start["my"]!["handCardIds"]!.ToJsonString(),root["my"]!["handCardIds"]!.ToJsonString());
            Assert.Single(root["practice"]!["trials"]!.AsArray());
            Assert.Equal(lines[0]!["title"]!.ToString(),root["practice"]!["trials"]![0]!["title"]!.ToString());
            game.SelectSeat(1);
            Assert.Empty(game.Snapshot()["practice"]!["trials"]!.AsArray());
        }
        finally { game.Close(); copy?.Close(); }
    }

    [Fact]
    public void 禁止共享访问未结束赛事与非本人窗口()
    {
        var f = Frame(false);
        void Reject(CloudReplayLoadResult r) =>
            Assert.Throws<ArgumentException>(()=>ReplayFork.Read(r,55,CardRulesetManager.Current,123));
        Reject(Replay(f,shared:true));
        Reject(Replay(f,ended:false));
        f["matchKind"]="Tournament";
        Reject(Replay(f));
        f["matchKind"]="Ranked";
        f["currentTurn"]=false;
        Reject(Replay(f));
        f["currentTurn"]=true;
        f["viewerKind"]="spectator";
        Reject(Replay(f));
    }
}
