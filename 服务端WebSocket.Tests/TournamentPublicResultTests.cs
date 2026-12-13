using System.Text.Json;
using GrandUMI.Game.Tournaments;
using Microsoft.AspNetCore.Http;
using Xunit;

namespace GrandUMI.Tests;

public sealed partial class TournamentStoreTests
{
    private Tournament FinishForPublication(bool elimination = true, int count = 5, int cut = 1)
    {
        var application = Application();
        application.SwissRounds = elimination ? 0 : 3;
        application.CutSize = elimination ? null : cut;
        application.BestOf = elimination ? 3 : 1;
        var t = _store.Execute("host", "举办者", false, application, now: Now);
        Command(t.Id, "approve", "admin", admin: true);
        for (var i = 0; i < count; i++)
        {
            var actor = $"private-user-{i}";
            Command(t.Id, "register", actor, deck: Deck("私密卡组名"));
            Command(t.Id, "checkin", actor, at: Start - 600_000);
        }
        for (var round = 0; round < 5; round++)
        {
            t = Command(t.Id, "openRound", at: Start);
            if (t.Status == "completed") break;
            NaturalFinish(t.Id);
            if (_store.Read(t.Id).Status == "completed") break;
        }
        t = _store.Read(t.Id);
        Assert.Equal("completed", t.Status);
        return t;
    }

    [Fact]
    public void 未完赛未发布未决申诉及归档赛事均不能匿名读取()
    {
        var live = Ready();
        Assert.Throws<InvalidOperationException>(() => Command(live.Id, "publishResults", "host"));
        var t = FinishForPublication();
        Assert.Equal("private", JsonSerializer.Deserialize<Tournament>("{}", TournamentStore.JsonOptions)!.ResultVisibility);
        Assert.False(JsonSerializer.Deserialize<TournamentEntrant>("{}", TournamentStore.JsonOptions)!.ShareAwardDeck);
        Assert.Empty(_store.ReadPublicResults(1, "").Items);
        Assert.Null(_store.ReadPublicResult(t.Id));
        foreach (var actor in new[] { "judge", "private-user-0", "stranger" })
            Assert.Throws<InvalidOperationException>(() => Command(t.Id, "publishResultsWithDecks", actor));
        _store.SystemUpdate(t.Id, current => { current.Appeals.Add(new() { Status = "open" }); return true; });
        Assert.Throws<InvalidOperationException>(() => Command(t.Id, "publishResults", "host"));
        _store.SystemUpdate(t.Id, current => { current.Appeals.Clear(); return true; });
        Command(t.Id, "publishResults", "host");
        Assert.NotNull(_store.ReadPublicResult(t.Id));
        Command(t.Id, "hideResults", "manager");
        Assert.Null(_store.ReadPublicResult(t.Id));
        Command(t.Id, "publishResults", "manager");
        foreach (var action in new[] { "archive", "restoreArchive" })
        {
            Command(t.Id, action, "admin", r => r.Reason = "整理", admin: true);
            Assert.Null(_store.ReadPublicResult(t.Id));
            Assert.Empty(_store.ReadPublicResults(1, "").Items);
        }
    }

    [Fact]
    public void 纯单败以桌级胜负判定冠军且不泄露账号房间和报名快照()
    {
        var t = FinishForPublication();
        _store.SystemUpdate(t.Id, current =>
        {
            current.Entrants.Single(e => e.Account == t.Champion).Name = "海风";
            current.Entrants.First(e => e.Account != t.Champion).Name = "QQ123456789";
            current.Entrants.Add(new() { Account = "候补", Name = "候补", Status = "removed" });
            var final = current.CurrentRound!.Tables.Single();
            final.RoomId = "私密房间";
            final.Games = [new("私密房间", "p1", "裁判记录", Start), new("私密房间", "draw", "裁判记录", Start)];
            return true;
        });
        Command(t.Id, "publishResultsWithDecks", "host");
        var summary = Assert.Single(_store.ReadPublicResults(1, "cut").Items);
        Assert.Empty(_store.ReadPublicResults(1, "swiss").Items);
        Assert.Equal(5, summary.Players);
        Assert.Equal(new ResultChampion("海风", "OP01-001"), summary.Champion);
        Assert.Equal(3, summary.BestOf);
        var detail = _store.ReadPublicResult(t.Id)!;
        Assert.Equal(new[] { 1, 2, 3, 3, 5 }, detail.Standings.Select(s => s.Placement));
        Assert.Equal(3, detail.Bracket[0].Tables.Count(m => m.Outcome == "bye"));
        var final = Assert.Single(detail.Bracket[^1].Tables);
        Assert.Equal(detail.Standings[0].No, final.First);
        Assert.Equal("p0", final.Outcome);
        Assert.Equal(1, final.Wins1);
        Assert.All(detail.Standings, s => Assert.Null(s.Deck));
        var json = JsonSerializer.Serialize(detail, TournamentStore.JsonOptions);
        foreach (var field in new[] { "private-user-", "123456789", "account", "owner", "roomId", "reason",
            "registration", "deckRaw", "contacts", "audit", "appeals", "description", "games", "shareAwardDeck" })
            Assert.DoesNotContain(field, json, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain(detail.Standings, s => s.Name == "候补");
    }

    [Fact]
    public void 本人和主办方双重授权才展示并列前三牌表且均可撤回()
    {
        var t = FinishForPublication(false, 8, 4);
        var standings = TournamentStore.Standings(t);
        var third = standings.First(s => s.Placement == 3).Account;
        var fifth = standings.Single(s => s.Placement == 5).Account;
        foreach (var actor in new[] { "host", "stranger", fifth })
            Assert.Throws<InvalidOperationException>(() => Command(t.Id, "shareAwardDeck", actor, r => r.TargetAccount = third));
        Command(t.Id, "shareAwardDeck", third, r => r.TargetAccount = t.Champion!);
        Command(t.Id, "publishResults", "manager");
        Assert.All(_store.ReadPublicResult(t.Id)!.Standings, s => Assert.Null(s.Deck));
        Command(t.Id, "publishResultsWithDecks", "host");
        var result = _store.ReadPublicResult(t.Id)!;
        Assert.Equal(3, result.Summary.SwissRounds);
        Assert.Equal(2, result.Bracket.Length);
        var granted = Assert.Single(result.Standings.Where(s => s.Deck is not null));
        Assert.Equal(3, granted.Placement);
        Assert.Equal(new ResultCard("OP01-006", 50), Assert.Single(granted.Deck!));
        Command(t.Id, "publishResults", "host");
        Assert.All(_store.ReadPublicResult(t.Id)!.Standings, s => Assert.Null(s.Deck));
        Command(t.Id, "publishResultsWithDecks", "host");
        Command(t.Id, "hideAwardDeck", third);
        Assert.All(_store.ReadPublicResult(t.Id)!.Standings, s => Assert.Null(s.Deck));
    }

    [Fact]
    public void 未获奖者的无效授权及含非卡号内容的快照不能进入公开牌表()
    {
        var t = FinishForPublication(false, 8);
        _store.SystemUpdate(t.Id, current =>
        {
            foreach (var entrant in current.Entrants) entrant.ShareAwardDeck = true;
            var winner = current.Entrants.Single(e => e.Account == t.Champion);
            winner.Deck = winner.Deck with { Leader = "私密信息" };
            var runner = current.Entrants.Single(e => e.Account == TournamentStore.Standings(current).Single(s => s.Placement == 2).Account);
            runner.Deck.Cards[0] = "OP01-006\n私密信息";
            return true;
        });
        Command(t.Id, "publishResultsWithDecks", "host");
        var detail = _store.ReadPublicResult(t.Id)!;
        Assert.Null(detail.Summary.Champion?.Leader);
        Assert.Equal(3, Assert.Single(detail.Standings.Where(s => s.Deck is not null)).Placement);
        Assert.Throws<InvalidOperationException>(() => Command(t.Id, "shareAwardDeck", t.Champion!));
    }

    [Fact]
    public void 瑞士轮直冠无淘汰对阵且访客接口拒绝无效参数()
    {
        var t = FinishForPublication(false, 8);
        IResult Read(string query) => WebSocketBridge.ReadTournamentResults(_store, new QueryCollection(
            Microsoft.AspNetCore.WebUtilities.QueryHelpers.ParseQuery(query)));
        int? Code(string query) => Assert.IsAssignableFrom<IStatusCodeHttpResult>(Read(query)).StatusCode;
        Assert.Equal(404, Code("?id=" + t.Id));
        Assert.Equal(404, Code("?id=错误"));
        Assert.Equal(404, Code("?id=" + Guid.NewGuid().ToString("N")));
        Assert.Equal(400, Code("?page=0"));
        Assert.Equal(400, Code("?stage=private"));
        Command(t.Id, "publishResults", "host");
        var detail = Assert.IsType<ResultDetail>(Assert.IsAssignableFrom<IValueHttpResult>(Read("?id=" + t.Id)).Value);
        Assert.Empty(detail.Bracket);
        Assert.Equal(3, detail.Summary.SwissRounds);
        Assert.Equal(1, detail.Summary.BestOf);
        Assert.Equal(1, detail.Standings.First().Placement);
        Assert.Single(_store.ReadPublicResults(1, "swiss").Items);
        Assert.Empty(_store.ReadPublicResults(2, "").Items);
    }

    [Fact]
    public void 历届赛果按实际开赛时间分页且重名选手可区分()
    {
        var source = FinishForPublication();
        foreach (var entrant in source.Entrants) entrant.Name = "重名选手";
        for (var i = 0; i < 13; i++)
        {
            var t = Create();
            _store.SystemUpdate(t.Id, current =>
            {
                current.Name = "社区赛第" + i + "届";
                current.ActualStartedAt = Start + i;
                current.Entrants = source.Entrants;
                current.Rounds = source.Rounds;
                current.Champion = source.Champion;
                current.ConfiguredSwissRounds = 0;
                current.Status = "completed";
                return true;
            });
            Command(t.Id, "publishResults", "host");
        }
        var first = _store.ReadPublicResults(1, "cut");
        Assert.Equal(12, first.Items.Length);
        Assert.True(first.HasMore);
        Assert.Equal("社区赛第12届", first.Items[0].Name);
        var detail = _store.ReadPublicResult(first.Items[0].Id)!;
        Assert.Equal(5, detail.Standings.Select(s => s.Name).Distinct().Count());
        Assert.Equal(detail.Summary.Champion!.Name, detail.Standings[0].Name);
        var last = _store.ReadPublicResults(2, "cut");
        Assert.False(last.HasMore);
        Assert.Equal("社区赛第0届", Assert.Single(last.Items).Name);
    }
}
