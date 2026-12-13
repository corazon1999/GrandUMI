using GrandUMI.Game.Tournaments;
using Microsoft.Data.Sqlite;
using Xunit;

namespace GrandUMI.Tests;

public sealed partial class TournamentStoreTests
{
    private Tournament StartCup(int count, int bestOf = 3, int rounds = 0)
    {
        var request = Application();
        request.BestOf = bestOf; request.SwissRounds = rounds;
        var t = _store.Execute("host", "举办者", false, request, now: Now);
        Command(t.Id, "approve", "admin", admin: true);
        for (var i = 0; i < count; i++)
        {
            Command(t.Id, "register", "p" + i, deck: Deck("锁定卡组"));
            Command(t.Id, "checkin", "p" + i);
        }
        return Command(t.Id, "openRound", at: Start);
    }

    private TournamentTable SeatCup(Tournament t)
    {
        var table = t.CurrentRound!.Tables.First(m => !m.Confirmed);
        Command(t.Id, "seat", table.Player0!, r => r.TableId = table.Id, at: Start);
        return Command(t.Id, "seat", table.Player1!, r => r.TableId = table.Id, at: Start)
            .CurrentRound!.Tables.Single(m => m.Id == table.Id);
    }

    [Theory]
    [InlineData(2, 0)] [InlineData(3, 1)] [InlineData(4, 0)] [InlineData(5, 3)]
    [InlineData(6, 2)] [InlineData(7, 1)] [InlineData(8, 0)]
    public void 纯单败全部签到者都有签位且只在首轮补轮空(int count, int byes)
    {
        var t = StartCup(count, 1);
        Assert.Equal(0, t.SwissRounds); Assert.Equal(count + byes, t.CutSize);
        var first = Assert.Single(t.Rounds);
        Assert.Equal("cut", first.Stage);
        Assert.Equal(byes, first.Tables.Count(m => m.Outcome == "bye"));
        Assert.Equal(count, first.Tables.SelectMany(m => new[] { m.Player0, m.Player1 }).OfType<string>().Distinct().Count());
        Assert.All(first.Tables.Where(m => m.Player1 is null), m =>
        {
            Assert.True(m.Confirmed); Assert.Null(m.RoomId); Assert.Empty(m.Games); Assert.Equal(m.Player0, m.Winner);
        });
        while (true)
        {
            NaturalFinish(t.Id); t = _store.Read(t.Id);
            if (t.Status == "completed") break;
            var winners = t.CurrentRound!.Tables.Select(m => m.Winner).Order().ToArray();
            t = Command(t.Id, "openRound", at: Start);
            Assert.Equal(winners, t.CurrentRound!.Tables.SelectMany(m => new[] { m.Player0, m.Player1 }).Order());
        }
        Assert.Equal(count - 1, t.Rounds.SelectMany(r => r.Tables).Count(m => m.Player1 is not null));
        var standings = TournamentStore.Standings(t);
        Assert.Equal(count, standings.Count); Assert.Equal(byes, standings.Sum(s => s.Byes));
        Assert.Equal(t.Champion, standings[0].Account); Assert.Equal(1, standings[0].Placement); Assert.Equal(2, standings[1].Placement);
        Assert.All(standings, s => Assert.InRange(s.Placement!.Value, 1, count));
    }

    [Fact]
    public void 三局两胜原桌续局平局不计分并在重启后保留选择权与截止时间()
    {
        var t = StartCup(2);
        var first = SeatCup(t);
        Command(t.Id, "adjustTableTime", configure: r => { r.TableId = first.Id; r.RemainingSeconds = 1200; r.Reason = "限时决赛"; }, at: Start);
        var at = DateTimeOffset.FromUnixTimeMilliseconds(Start + 5000);
        var store = new TournamentStore(Path.Combine(_root, "tournaments.db"));
        TournamentTable Record(TournamentTable prior, int? winner)
        {
            TournamentRuntime.RecordResult(store, prior.RoomId!, winner, "本局结束", at.UtcDateTime);
            var updated = store.Read(t.Id);
            TournamentRuntime.RecordResult(store, prior.RoomId!, 1, "迟到终局", at.UtcDateTime);
            Assert.Equal(updated.Revision, store.Read(t.Id).Revision);
            var table = Assert.Single(updated.CurrentRound!.Tables);
            Assert.Equal(first.Id, table.Id); Assert.Equal(first.Player0, table.Player0); Assert.Equal(first.Player1, table.Player1);
            Assert.Equal(Start + 1_200_000, TournamentStore.TableDeadline(updated.CurrentRound, table));
            Assert.True(table.Seated0 && table.Seated1);
            return table;
        }
        var second = Record(first, 0);
        Assert.Equal("cut", store.FindByRoom(first.RoomId!)?.Status);
        Assert.Equal(t.Id, store.FindByRoom(second.RoomId!)?.Id);
        Assert.Equal("starting", second.Status); Assert.Equal(1, second.NextChooser); Assert.False(second.Confirmed);
        Assert.False(TournamentRuntime.CanStartNextGame(second, at));
        Assert.True(TournamentRuntime.CanStartNextGame(second, at.AddSeconds(5)));
        Assert.Throws<InvalidOperationException>(() => Command(t.Id, "openRound"));
        var third = Record(second, null);
        Assert.Null(third.NextChooser); Assert.Equal((1, 0), (third.Wins0, third.Wins1));
        var fourth = Record(third, 1);
        Assert.Equal(0, fourth.NextChooser); Assert.Equal((1, 1), (fourth.Wins0, fourth.Wins1));
        var last = Record(fourth, 0);
        Assert.True(last.Confirmed); Assert.Equal("p0", last.Outcome); Assert.Equal((2, 1), (last.Wins0, last.Wins1));
        Assert.Equal(4, last.Games.Select(game => game.RoomId).Distinct().Count());
        Assert.Equal(new[] { "p0", "draw", "p1", "p0" }, last.Games.Select(game => game.Outcome));
        var done = store.Read(t.Id);
        Assert.Equal("completed", store.FindByRoom(first.RoomId!)?.Status);
        Assert.Equal("completed", done.Status); Assert.Equal(first.Player0, done.Champion);
        var detail = WebSocketBridge.BuildTournamentResponse(done, "host", false, "查看").GetProperty("tournament");
        Assert.Equal(3, detail.GetProperty("bestOf").GetInt32());
        Assert.Equal(2, detail.GetProperty("rounds")[0].GetProperty("tables")[0].GetProperty("wins0").GetInt32());
        Assert.Contains("没有该局", Assert.Throws<InvalidOperationException>(() =>
            WebSocketBridge.LoadTournamentTableReplay(done, "host", false, first.Id, null, 5)).Message);
        Assert.Contains("仅本场", Assert.Throws<InvalidOperationException>(() =>
            WebSocketBridge.LoadTournamentTableReplay(done, "p0", false, first.Id, null, 1)).Message);
    }

    [Theory]
    [InlineData(true)] [InlineData(false)]
    public void 三局两胜瑞士轮两局结束只计一分且退赛或判定可终止续局(bool withdraw)
    {
        var t = StartCup(4, rounds: 3);
        var first = SeatCup(t);
        TournamentRuntime.RecordResult(_store, first.RoomId!, 1, "首胜", DateTime.UtcNow);
        t = _store.Read(t.Id);
        Assert.All(TournamentStore.Standings(t), s => Assert.Equal(0, s.Points));
        TournamentRuntime.RecordResult(_store, t.CurrentRound!.Tables[0].RoomId!, 1, "再胜", DateTime.UtcNow);
        t = _store.Read(t.Id);
        Assert.Equal(1, TournamentStore.Standings(t).Single(s => s.Account == first.Player1).Points);
        var other = SeatCup(t);
        TournamentRuntime.RecordResult(_store, other.RoomId!, 0, "首胜", DateTime.UtcNow);
        var pending = _store.Read(t.Id).CurrentRound!.Tables[1];
        t = withdraw ? Command(t.Id, "withdraw", pending.Player0!, r => r.ConfirmWithdrawal = true)
            : Command(t.Id, "adjudicate", configure: r => { r.TableId = pending.Id; r.Outcome = "p1"; r.Reason = "裁判确认整桌结果"; });
        TournamentRuntime.RecordResult(_store, pending.RoomId!, 0, "迟到终局", DateTime.UtcNow);
        Assert.Equal(t.Revision, _store.Read(t.Id).Revision);
        Assert.Equal("settled", t.CurrentRound!.Status); Assert.Equal("p1", t.CurrentRound.Tables[1].Outcome);
        Assert.Single(t.CurrentRound.Tables[1].Games);
    }

    [Theory]
    [InlineData(0)] [InlineData(2)] [InlineData(5)]
    public void 不支持的每桌局制被拒绝(int bestOf)
    {
        var request = Application(); request.BestOf = bestOf;
        Assert.Throws<InvalidOperationException>(() => _store.Execute("host", "举办者", false, request, now: Now));
        Assert.Empty(_store.ReadAll());
    }

    [Fact]
    public void 单局淘汰赛平局不淘汰双方且续局受阻后重新落座不重置计时()
    {
        var t = StartCup(2, 1);
        var first = SeatCup(t);
        TournamentRuntime.RecordResult(_store, first.RoomId!, null, "平局", DateTime.UtcNow);
        _store.SystemUpdate(t.Id, saved =>
        {
            var table = saved.CurrentRound!.Tables[0];
            table.Status = "blocked"; table.Seated0 = table.Seated1 = false;
            return true;
        });
        Command(t.Id, "seat", first.Player0!, r => r.TableId = first.Id, at: Start + 600_000);
        var again = Command(t.Id, "seat", first.Player1!, r => r.TableId = first.Id, at: Start + 610_000);
        var next = again.CurrentRound!.Tables[0];
        Assert.Equal("starting", next.Status); Assert.Null(next.NextChooser);
        Assert.Equal(first.StartedAt, next.StartedAt); Assert.NotEqual(first.RoomId, next.RoomId);
        TournamentRuntime.RecordResult(_store, next.RoomId!, 1, "决胜局", DateTime.UtcNow);
        Assert.Equal(first.Player1, _store.Read(t.Id).Champion);
    }

    [Fact]
    public void 旧库缺少赛制和局分仍能读取并按原瑞士单局结算平局()
    {
        var path = Path.Combine(_root, "old.db");
        using (var c = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = path, Pooling = false }.ToString()))
        {
            c.Open();
            using var sql = c.CreateCommand();
            sql.CommandText = """
                CREATE TABLE tournaments (id TEXT PRIMARY KEY, revision INTEGER NOT NULL, document TEXT NOT NULL);
                INSERT INTO tournaments VALUES('legacy', 8,
                '{"id":"legacy","revision":8,"status":"swiss","startedEntrantCount":6,"rounds":[{"number":1,"tables":[{"id":"old","player0":"甲","player1":"乙","roomId":"old-room","status":"playing"}]}]}');
                """;
            sql.ExecuteNonQuery();
        }
        var store = new TournamentStore(path);
        var old = store.Read("legacy");
        Assert.Equal(1, old.BestOf); Assert.Equal(3, old.SwissRounds); Assert.Equal(4, old.CutSize);
        Assert.Empty(old.CurrentRound!.Tables[0].Games);
        TournamentRuntime.RecordResult(store, "old-room", null, "平局", DateTime.UtcNow);
        var saved = new TournamentStore(path).Read("legacy");
        Assert.Equal(9, saved.Revision); Assert.Equal("doubleLoss", saved.CurrentRound!.Tables[0].Outcome);
        Assert.Equal("draw", Assert.Single(saved.CurrentRound.Tables[0].Games).Outcome);
        Assert.Equal("settled", saved.CurrentRound.Status);
    }
}
