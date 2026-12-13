using System.Text.Json;
using GrandUMI.Cards;
using GrandUMI.Game.Tournaments;
using GrandUMI.Persistence;
using Xunit;

namespace GrandUMI.Tests;

public sealed partial class TournamentStoreTests
{
    [Fact]
    public void 赛事规则_口令独立存储且换卡组重验并可替换清除()
    {
        var app = Application();
        app.EntryCode = "secret-hoist-7788";
        var t = _store.Execute("host", "举办者", false, app, now: Now);
        Tournament Edit(string? newCode = null, bool clear = false)
        {
            var edit = Application();
            edit.Id = t.Id;
            edit.Revision = _store.Read(t.Id).Revision;
            edit.Action = "edit";
            edit.EntryCode = newCode;
            edit.ClearEntryCode = clear;
            _store.Execute("host", "举办者", false, edit, now: Now);
            return Command(t.Id, "approve", "admin", admin: true);
        }
        var saved = Edit();
        Assert.True(saved.EventRules.RequiresCode);
        Assert.DoesNotContain(app.EntryCode, JsonSerializer.Serialize(saved));
        var response = WebSocketBridge.BuildTournamentResponse(saved, "host", true, "read");
        Assert.DoesNotContain(app.EntryCode, response.GetRawText());
        Assert.DoesNotContain("digest", response.GetRawText());
        Assert.DoesNotContain("entryCode", response.GetRawText());
        Tournament Register(string? code = null) =>
            Command(t.Id, "register", "p0", r => r.EntryCode = code, deck: Deck("报名卡组"));
        Assert.Throws<InvalidOperationException>(() => Register());
        Assert.Throws<InvalidOperationException>(() => Register("错误的口令"));
        Assert.Single(Register(app.EntryCode).Entrants);
        Assert.Throws<InvalidOperationException>(() => Register());
        Edit("新的口令");
        Assert.Throws<InvalidOperationException>(() => Register(app.EntryCode));
        Assert.Single(Register("新的口令").Entrants);
        Assert.False(Edit(clear: true).EventRules.RequiresCode);
        Assert.Single(Register().Entrants);
    }

    [Fact]
    public void 赛事规则_校验领航类型冲突及报名和换组()
    {
        TestScene.New();
        var app = Application();
        app.AllowedLeaders = ["OP01-006"];
        Assert.Throws<InvalidOperationException>(() => _store.Execute("host", "举办者", false, app, now: Now));
        app.AllowedLeaders = [" op01-001 ", "OP01-001"];
        app.BannedLeaders = ["OP01-001"];
        Assert.Throws<InvalidOperationException>(() => _store.Execute("host", "举办者", false, app, now: Now));
        app.BannedLeaders = ["OP15-001"];
        var t = _store.Execute("host", "举办者", false, app, now: Now);
        Assert.Equal("OP01-001", Assert.Single(t.EventRules.AllowedLeaders));
        Command(t.Id, "approve", "admin", admin: true);
        Tournament Register(string leader) => Command(t.Id, "register", "p", deck: Deck("报名") with { Leader = leader });
        Assert.Contains("禁用", Assert.Throws<InvalidOperationException>(() => Register("op15-001")).Message);
        Assert.Single(Register("OP01-001").Entrants);
        Assert.Contains("限定", Assert.Throws<InvalidOperationException>(() => Register("OP14-020")).Message);
        Assert.Equal("OP01-001", _store.Read(t.Id).Entrants.Single().Deck.Leader);
        var edit = Application();
        edit.Action = "edit"; edit.Id = t.Id; edit.Revision = _store.Read(t.Id).Revision; edit.AllowedLeaders = [];
        Assert.Throws<InvalidOperationException>(() => _store.Execute("host", "举办者", false, edit, now: Now));
    }

    [Fact]
    public void 赛事规则_以真实开赛为界隐藏名单与裁判卡组并保留本人回执()
    {
        TestScene.New();
        var app = Application();
        app.HideLeaders = true;
        var t = _store.Execute("host", "举办者", false, app, now: Now);
        Command(t.Id, "approve", "admin", admin: true);
        foreach (var name in new[] { "p0", "p1" })
        {
            Command(t.Id, "register", name, deck: Deck("报名"));
            t = Command(t.Id, "checkin", name);
        }
        JsonElement View(string viewer) => WebSocketBridge.BuildTournamentResponse(t, viewer, viewer == "admin", "read").GetProperty("tournament");
        foreach (var viewer in new[] { "host", "judge", "admin", "guest", "manager" })
        {
            Assert.DoesNotContain("OP01-001", View(viewer).GetRawText());
            Assert.All(View(viewer).GetProperty("entrants").EnumerateArray(), row =>
            {
                Assert.Equal("", row.GetProperty("leader").GetString());
                Assert.Equal(JsonValueKind.Null, row.GetProperty("deckRaw").ValueKind);
            });
        }
        Assert.StartsWith("OP01-001", View("p0").GetProperty("mine").GetProperty("deckRaw").GetString());
        Assert.DoesNotContain("OP01", Assert.Throws<InvalidOperationException>(() => WebSocketBridge.ValidateTournamentStartDecks(t)).Message);
        t = Command(t.Id, "openRound", at: Start - 60_000);
        Assert.Equal("OP01-001", View("guest").GetProperty("entrants")[0].GetProperty("leader").GetString());
        Assert.StartsWith("OP01-001", View("judge").GetProperty("entrants")[0].GetProperty("deckRaw").GetString());
    }

    [Fact]
    public async Task 定时开赛_复核卡组并沿用首轮流程且并发只开一次()
    {
        TestScene.New();
        var leader = CardDatabase.Get("OP15-001")!;
        var cards = CardDatabase.GetBySet("OP15").Where(c => c.Kind != CardKind.Leader && c.SharesColorWith(leader))
            .SelectMany(c => Enumerable.Repeat(c.Number, 4)).Take(50).ToArray();
        var deck = new StoredDeck { Name = "测试卡组", Leader = leader.Number, Cards = cards };
        var t = Create();
        foreach (var name in new[] { "p0", "p1", "p2" })
        {
            t = Command(t.Id, "register", name, deck: deck);
            if (name != "p2") t = Command(t.Id, "checkin", name);
        }
        Assert.Null(_store.TryScheduledStart(t, Start, WebSocketBridge.ValidateTournamentStartDecks));
        Assert.Throws<InvalidOperationException>(() => Command(t.Id, "scheduleStart", "p1", r => r.AutoStart = true));
        t = Command(t.Id, "scheduleStart", "host", r => r.AutoStart = true);
        Assert.Null(_store.TryScheduledStart(t, Start - 1, WebSocketBridge.ValidateTournamentStartDecks));
        var reloaded = new TournamentStore(Path.Combine(_root, "tournaments.db"));
        var starts = await Task.WhenAll(new[] { reloaded, _store }.Select(store => Task.Run(() =>
            store.TryScheduledStart(t, Start, WebSocketBridge.ValidateTournamentStartDecks))));
        var first = Assert.Single(starts, item => item is not null);
        Assert.NotNull(first);
        Assert.Null(first.EventRules.StartFailure);
        Assert.Equal(2, first.StartedEntrantCount);
        Assert.Single(first.Rounds);
        Assert.Null(_store.TryScheduledStart(t, Start, WebSocketBridge.ValidateTournamentStartDecks));
        Assert.Null(_store.TryScheduledStart(first, Start + 1, WebSocketBridge.ValidateTournamentStartDecks));
        Assert.Single(_store.Read(t.Id).Rounds);
    }

    [Fact]
    public void 定时开赛_改期后旧计划失效且签到不足只提示一次()
    {
        var t = Create();
        var original = Command(t.Id, "scheduleStart", "host", r => r.AutoStart = true);
        var newStart = Start + 600_000;
        var later = Command(t.Id, "reschedule", "host", r =>
        {
            r.StartsAt = newStart;
            r.RegistrationClosesAt = newStart - 300_000;
            r.Reason = "调整时间";
        });
        Assert.Null(_store.TryScheduledStart(original, Start, WebSocketBridge.ValidateTournamentStartDecks));
        Assert.Null(_store.TryScheduledStart(later, Start, WebSocketBridge.ValidateTournamentStartDecks));
        var failed = _store.TryScheduledStart(later, newStart, WebSocketBridge.ValidateTournamentStartDecks)!;
        Assert.Contains("签到", failed.EventRules.StartFailure);
        Assert.Equal("approved", failed.Status);
        Assert.Empty(failed.Rounds);
        Assert.Null(_store.TryScheduledStart(failed, newStart + 1, WebSocketBridge.ValidateTournamentStartDecks));
        Assert.Single(_store.Read(t.Id).Audit, a => a.Action == "scheduleStartFailed");
        var manual = Command(t.Id, "scheduleStart", "manager", r => r.AutoStart = false, newStart + 1);
        Assert.False(manual.EventRules.AutoStart);
        Assert.Null(manual.EventRules.StartFailure);
    }

    [Fact]
    public void 定时开赛_无效卡组不绕过复核且具体错误仅主办方可见()
    {
        TestScene.New();
        var t = Create();
        foreach (var account in new[] { "p0", "p1" })
        {
            Command(t.Id, "register", account, deck: Deck("待复核卡组"));
            Command(t.Id, "checkin", account);
        }
        t = Command(t.Id, "scheduleStart", "host", r => r.AutoStart = true);
        var failed = _store.TryScheduledStart(t, Start, WebSocketBridge.ValidateTournamentStartDecks)!;
        Assert.Equal("approved", failed.Status);
        Assert.Empty(failed.Rounds);
        string? ErrorFor(string account) => WebSocketBridge.BuildTournamentResponse(failed, account, false, "read")
            .GetProperty("tournament").GetProperty("eventRules").GetProperty("startFailure").GetString();
        Assert.Contains("卡组不符合", ErrorFor("host"));
        Assert.DoesNotContain("卡组不符合", ErrorFor("p1"));
    }

    [Fact]
    public async Task 赛事提醒_仅通知未签到者且按场授权重启去重和退赛撤销()
    {
        var t = Create();
        foreach (var account in new[] { "p0", "p1", "p2" }) Command(t.Id, "register", account, deck: Deck("报名"));
        t = Command(t.Id, "checkin", "p2");
        var now = Start - 900_001;
        var inbox = new List<string>();
        var online = new List<string>();
        var fake = new TournamentReminders(_store, _ => true, (n, _) => online.Add(n.Account),
            _ => new("user@example.test", "邮箱指纹"), (address, n, _) => { inbox.Add(n.Account); return Task.CompletedTask; }, () => now);
        Assert.Throws<InvalidOperationException>(() => _store.SetEventSubscription(t.Id, "other", "邮箱指纹", true, now));
        Assert.Throws<InvalidOperationException>(() => _store.SetEventSubscription(t.Id, "p0", null, true, now));
        Assert.True(_store.SetEventSubscription(t.Id, "p0", "邮箱指纹", true, now));
        Assert.True(_store.SetEventSubscription(t.Id, "P0", "邮箱指纹", null, now));
        Assert.False(_store.SetEventSubscription(t.Id, "p0", "新地址", null, now));
        fake.DispatchOnline(t, default);
        await fake.DispatchMailAsync(t, default);
        Assert.Empty(inbox);
        now++;
        fake.DispatchOnline(t, default);
        await fake.DispatchMailAsync(t, default);
        Assert.Equal(new[] { "p0", "p1" }, online);
        Assert.Equal("p0", Assert.Single(inbox));
        var reloaded = new TournamentStore(Path.Combine(_root, "tournaments.db"));
        var notice = TournamentReminder.Due(t, now).First();
        Assert.False(reloaded.ClaimReminder(TournamentReminder.Due(t, now).Last(), "邮箱指纹", now));
        Assert.False(reloaded.ClaimReminder(notice, "邮箱指纹", now + 60_000));
        Assert.False(reloaded.ClaimReminder(notice, null, now + 60_000));
        Assert.Empty(TournamentReminder.Due(t, Start - 300_000));
        Command(t.Id, "withdraw", "p0", at: now);
        Assert.Empty(reloaded.ReadEventSubscriptions(t.Id));
    }

    [Fact]
    public async Task 赛事提醒_离线按桌发送且跳过轮空已落座与撤销授权()
    {
        var t = Underfilled(3);
        var table = t.CurrentRound!.Tables.Single(m => m.Player1 != null);
        var inbox = new List<TournamentReminder>();
        var now = Now;
        var active = table.Player1!;
        var fake = new TournamentReminders(_store, _ => false, (_, _) => throw new InvalidOperationException("不应在线通知"),
            _ => new("user@example.test", "有效地址"), (_, n, _) => { inbox.Add(n); return Task.CompletedTask; }, () => now);
        Assert.Equal(2, TournamentReminder.Due(t, now).Count());
        t = Command(t.Id, "seat", table.Player0!, r => r.TableId = table.Id);
        Assert.Equal(active, Assert.Single(TournamentReminder.Due(t, now)).Account);
        _store.SetEventSubscription(t.Id, active, "原地址", true, now);
        await fake.DispatchMailAsync(t, default);
        Assert.Empty(inbox);
        _store.SetEventSubscription(t.Id, active, "有效地址", true, now);
        _store.SetEventSubscription(t.Id, active, null, false, now);
        await fake.DispatchMailAsync(t, default);
        Assert.Empty(inbox);
        _store.SetEventSubscription(t.Id, active, "有效地址", true, now);
        await fake.DispatchMailAsync(t, default);
        await fake.DispatchMailAsync(t, default);
        Assert.Equal("seat:" + table.Id, Assert.Single(inbox).EventKey);
        Assert.Empty(TournamentReminder.Due(t, now + 300_000));
    }

    [Fact]
    public async Task 赛事提醒_失败有界重试且签到后丢弃过时投递()
    {
        var t = Create();
        t = Command(t.Id, "register", "p0", deck: Deck("报名"));
        var now = Start - 900_000;
        var attempts = 0;
        var fake = new TournamentReminders(_store, _ => false, (_, _) => { },
            _ => new("user@example.test", "测试地址"), (_, _, _) => { attempts++; throw new IOException("模拟失败"); }, () => now);
        _store.SetEventSubscription(t.Id, "p0", "测试地址", true, now);
        await fake.DispatchMailAsync(t, default);
        await fake.DispatchMailAsync(t, default);
        Assert.Equal(1, attempts);
        now += 30_000;
        await fake.DispatchMailAsync(t, default);
        Assert.Equal(2, attempts);
        Command(t.Id, "checkin", "p0", at: now);
        now += 30_000;
        await fake.DispatchMailAsync(t, default);
        Assert.Equal(2, attempts);
        t = Command(t.Id, "register", "p1", deck: Deck("报名"));
        _store.SetEventSubscription(t.Id, "p1", "测试地址", true, now);
        for (var i = 0; i < 5; i++)
        {
            await fake.DispatchMailAsync(t, default);
            now += 30_000;
        }
        Assert.Equal(5, attempts);
    }

    [Fact]
    public void 赛事提醒_仅选本环境注册邮箱或当前绑定且换绑令指纹失效()
    {
        var players = new PlayerDataStore(Path.Combine(_root, "players.db"));
        players.Initialize();
        players.Login("测试主办方");
        players.Login("测试选手");
        var db = new SharedAccountDatabase(Path.Combine(_root, "accounts.db"));
        var auth = new AccountAuthenticationStore(players, db);
        auth.Initialize();
        var access = new QqAccessStore(db, ["测试主办方"]);
        access.Initialize();
        access.Import("测试主办方", "[\"12345\",\"23456\"]");
        Assert.True(auth.Authenticate("测试选手", "test-password", null).Success);
        Assert.True(access.EvaluateLogin("测试选手", "12345").Allowed);
        var first = auth.ReadTournamentMailContact("local", "测试选手")!;
        Assert.Equal("12345@qq.com", first.Address);
        using var c = db.OpenConnection();
        using var command = c.CreateCommand();
        command.CommandText = "UPDATE shared_account_qq_bindings SET qq='23456', revision=revision+1 WHERE account_key='测试选手'";
        Assert.Equal(1, command.ExecuteNonQuery());
        Assert.NotEqual(first.Fingerprint, auth.ReadTournamentMailContact("local", "测试选手")!.Fingerprint);
        var token = auth.BeginInternationalEmailRegistration("local", "USER@EXAMPLE.TEST")!.VerificationToken!;
        auth.RegisterInternationalEmail("local", token, "本地邮箱选手", "test-password");
        Assert.Null(auth.ReadTournamentMailContact("other", "本地邮箱选手"));
        Assert.Equal("USER@EXAMPLE.TEST", auth.ReadTournamentMailContact("local", "本地邮箱选手")!.Address);
    }
}
