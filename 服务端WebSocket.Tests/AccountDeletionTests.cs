using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using GrandUMI.Game.Ranked;
using GrandUMI.Game.Stats;
using GrandUMI.Game.Tournaments;
using GrandUMI.Persistence;
using Microsoft.Data.Sqlite;
using Xunit;

namespace GrandUMI.Tests;

[Collection("持久化目录隔离")]
public sealed class AccountDeletionTests : IDisposable
{
    private const string Actor = "EraseDemo";
    private const string Password = "fixture-pass-123";
    private readonly string _root;
    private readonly PlayerDataStore _players;
    private readonly SingleWriterLease _lease;
    private readonly Clock _clock = new();
    private readonly Dictionary<string, string> _settings;
    private readonly AccountAuthenticationStore _auth;
    private readonly AccountDeletionService _service;
    private readonly string _token;
    private string Db(string file = "players.db") => Path.Combine(_root, file);
    private sealed class Clock : TimeProvider
    {
        internal DateTimeOffset Now = DateTimeOffset.UtcNow;
        public override DateTimeOffset GetUtcNow() => Now;
    }

    public AccountDeletionTests()
    {
        var temp = Environment.GetEnvironmentVariable("GRANDUMI_TEST_TEMP_ROOT")
            ?? throw new InvalidOperationException("注销测试需要隔离测试目录。");
        _root = Path.Combine(temp, "delete-test-" + Guid.NewGuid().ToString("N"));
        _lease = SingleWriterLease.Acquire(_root, "local-standalone");
        _players = new PlayerDataStore(Db());
        _players.Initialize();
        _players.LoginSharedAccount(Actor, "演练昵称");
        _players.Login("OtherDemo");
        _auth = new(_players, new SharedAccountDatabase(Db()));
        _auth.Initialize();
        _token = _auth.Authenticate(Actor, Password, null).AuthToken!;
        Assert.NotNull(_token);
        _settings = new()
        {
            ["GRANDUMI_DATA_DIR"] = _root,
            ["GRANDUMI_ACCOUNT_DELETION"] = "standalone",
            ["GRANDUMI_NODE_ID"] = "local-standalone",
        };
        _service = OpenService()!;
        Assert.NotNull(_service);
    }

    private AccountDeletionService? OpenService() =>
        AccountDeletionService.ForStandalone(Db(), Db(), _lease, key => _settings.GetValueOrDefault(key), _clock);

    public void Dispose()
    {
        _lease.Dispose();
        _service.Dispose();
        SqliteConnection.ClearAllPools();
        Directory.Delete(_root, recursive: true);
    }

    private object? Sql(string sql, string file = "players.db", params (string Name, object Value)[] parameters)
    {
        using var db = new SqliteConnection(new SqliteConnectionStringBuilder
        {
            DataSource = Db(file), Pooling = false, ForeignKeys = true, Mode = SqliteOpenMode.ReadWrite
        }.ToString());
        db.Open();
        using var command = db.CreateCommand();
        command.CommandText = sql;
        foreach (var (name, value) in parameters) command.Parameters.AddWithValue("$" + name, value);
        return command.ExecuteScalar();
    }

    private static string Id() => Guid.NewGuid().ToString("N");
    private static AccountDeletionCommand Status(string name = Actor) => new(Id(), "status", name);
    private AccountDeletionReply Send(AccountDeletionCommand command) => _service.Handle(Actor, command, () => true);
    private AccountDeletionCommand Apply() => new(Id(), "apply", Actor, "standalone", Send(Status()).Revision,
        Password, "确认注销", true);

    [Fact]
    public void 默认拒绝共享库回退路径和非独占节点()
    {
        string? Read(string key) => _settings.GetValueOrDefault(key);
        Assert.Null(AccountDeletionService.ForStandalone(Db(), Db("shared.db"), _lease, Read));
        Assert.Null(AccountDeletionService.ForStandalone(Db(), Db(), null, Read));
        foreach (var key in new[] { "ACCOUNT_DB", "ACCOUNT_DB_ACTIVATION_MARKER", "ACCOUNT_DB_PREPARED_MARKER",
                     "ACCOUNT_DB_ALLOW_LOCAL_FALLBACK", "FIXED_TEST_ACCOUNTS", "RANKED_DB", "LEADER_STATS_READ_PATH" })
        {
            _settings["GRANDUMI_" + key] = "1";
            Assert.Null(OpenService());
            _settings.Remove("GRANDUMI_" + key);
        }
        _settings["GRANDUMI_NODE_ID"] = "hk-test-01";
        Assert.Null(OpenService());
        _settings["GRANDUMI_NODE_ID"] = "local-standalone";
        _settings.Remove("GRANDUMI_ACCOUNT_DELETION");
        Assert.Null(OpenService());
        Assert.Null(AccountDeletionService.ForRehearsal(null));
        Assert.Null(Sql("SELECT 1 FROM sqlite_master WHERE name='account_deletion_requests'"));
    }

    [Fact]
    public void 仅本人当前会话可操作且密码令牌不可替代复验()
    {
        var apply = Apply();
        Assert.False(_service.Handle(Actor, apply, () => false).Result);
        Assert.False(_service.Handle("释迦", Status("释迦"), () => true).Result);
        Assert.False(Send(apply with { Account = "OtherDemo" }).Result);
        Assert.False(Send(apply with { CurrentPassword = _token }).Result);
        Assert.False(Send(apply with { CurrentPassword = null }).Result);
        Assert.False(Send(apply with { Accepted = false }).Result);
        Assert.False(Send(apply with { Mode = "rehearsal" }).Result);
        Assert.False(Send(apply with { Confirmation = "确认演练" }).Result);
        Assert.False(Send(apply with { Revision = Id() }).Result);
        var checks = 0;
        Assert.False(_service.Handle(Actor, apply, () => ++checks < 3).Result);
        Assert.Equal("idle", Send(Status()).State);
        Assert.Equal(1L, Sql("SELECT count(*) FROM shared_player_auth_sessions"));
    }

    [Fact]
    public async Task 并发申请只受理一次且撤销后旧请求不能复活()
    {
        var first = Apply();
        var second = first with { RequestId = Id() };
        using var other = OpenService()!;
        var results = await Task.WhenAll(Task.Run(() => Send(first)),
            Task.Run(() => other.Handle(Actor, second, () => true)));
        var pending = Assert.Single(results.Where(r => r.Result));
        _clock.Now = _clock.Now.AddHours(3);
        Assert.Equal(pending.Revision, Send(results[0].Result ? first : second).Revision);
        Assert.Equal(pending.DueAt, Send(Status()).DueAt);
        var cancel = new AccountDeletionCommand(Id(), "cancel", Actor, "standalone", pending.Revision, Password);
        Assert.False(Send(cancel with { CurrentPassword = "口令错误" }).Result);
        var cancelled = Send(cancel);
        Assert.Equal("cancelled", cancelled.State);
        Assert.Equal(cancelled.Revision, Send(cancel).Revision);
        Assert.False(Send(first).Result);
        Assert.False(Send(second).Result);
        _clock.Now = _clock.Now.AddDays(2);
        Assert.Equal(0, other.ProcessDueBeforeStartup());
        Assert.Equal("cancelled", other.Handle(Actor, Status(), () => true).State);
    }

    [Fact]
    public void 固定账号演练复验独立凭证并且不访问共享账号库()
    {
        var shared = new SharedAccountDatabase(Db("fake-shared.db"));
        shared.Initialize();
        var fixedAccounts = FixedTestAccounts.Create(_players, shared, "1", "hk-test-01")!;
        using var demo = AccountDeletionService.ForRehearsal(fixedAccounts, _clock)!;
        using var denied = File.Open(shared.DatabasePath, FileMode.Open, FileAccess.Read, FileShare.None);
        using var playersDenied = File.Open(Db(), FileMode.Open, FileAccess.Read, FileShare.None);
        Assert.False(demo.Handle(Actor, Status(), () => true).Result);
        const string name = "test01";
        AccountDeletionReply Verify(AccountDeletionCommand request) => demo.Handle(name, request, () => true);
        var before = Verify(Status(name));
        var apply = new AccountDeletionCommand(Id(), "apply", name, before.Mode, before.Revision,
            FixedTestAccounts.Password, "确认演练", true);
        Assert.False(Verify(apply with { CurrentPassword = "错误密码" }).Result);
        Assert.False(Verify(apply with { Mode = "standalone", Confirmation = "确认注销" }).Result);
        var accepted = Verify(apply);
        Assert.Equal("pending", accepted.State);
        Assert.Equal(30_000, accepted.DueAt - accepted.ServerNow);
        _clock.Now = _clock.Now.AddSeconds(30);
        var complete = Verify(Status(name));
        Assert.Equal("completed", complete.State);
        Assert.Equal(accepted.Revision, complete.Revision);
        Assert.Equal(0, demo.ProcessDueBeforeStartup());
        Assert.Equal(16L, Sql("SELECT count(*) FROM shared_player_credentials", "fixed-test-accounts.db"));
        Assert.Equal(0L, Sql("SELECT count(*) FROM shared_player_auth_sessions", "fixed-test-accounts.db"));
        Assert.Null(Sql("SELECT 1 FROM sqlite_master WHERE name='account_deletion_requests'", "fixed-test-accounts.db"));
    }

    private void PrepareHistory()
    {
        using var stats = new LeaderStatsStore(Db("leader-stats.db"));
        stats.Initialize();
        var champions = new LeaderChampionStore(stats.DatabasePath);
        champions.Initialize();
        var hash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(Actor.ToUpperInvariant()))).ToLowerInvariant();
        Sql("""
            INSERT INTO match_results VALUES('m1','2026','Ranked',$hash,'other','L0','L1',0,1,7,'胜负',1,NULL,1);
            INSERT INTO match_results VALUES('m2','2026','Ranked','other',$hash,'L0','L1',1,0,8,'胜负',1,NULL,1);
            INSERT INTO champion_match_results VALUES('m1','2026',$hash,'other','L0','L1',0);
            """, "leader-stats.db", ("hash", hash));
        foreach (var file in new[] { "ranked.db", "ranked-wild.db" })
        {
            new RankedStore(Db(file), champions, stats).Initialize();
            Sql("""
                INSERT INTO ranked_matches VALUES('m1','S1','2026',$hash,'other',0,1,-1);
                INSERT INTO rank_rating_events(match_id,season_id,account_key,rating_before,rating_after,rp_before,rp_after,created_at_utc)
                    VALUES('m1','S1',$hash,1,2,3,4,'2026');
                INSERT INTO rank_profiles VALUES('S1',$hash,'演练昵称',1,1,1,1,1,1,1,1,0,'2026');
                """, file, ("hash", hash));
        }
        var online = new OnlinePlayerHistoryStore(Db("online-player-history.db"));
        online.Initialize();
        online.RecordActivePlayer(Actor);
        SqliteConnection.ClearAllPools();
        _ = new TournamentStore(Db("tournaments.db"));
        var t = new Tournament
        {
            Id = "cup", Revision = 2, Status = "completed", Owner = "OtherDemo", Champion = Actor,
            Entrants = [new() { Account = Actor, Name = "演练昵称", DeckRaw = "秘密卡组" },
                new() { Account = "OtherDemo", Name = "其他选手" }],
            Rounds = [new() { Tables = [new() { Player0 = Actor, Player1 = "OtherDemo", Outcome = "p0" }] }],
            Audit = [new(0, Actor, "register", "演练昵称")],
        };
        Sql("INSERT INTO tournaments VALUES('cup',2,$doc)", "tournaments.db",
            ("doc", JsonSerializer.Serialize(t, TournamentStore.JsonOptions)));
        Sql("""
            CREATE TABLE IF NOT EXISTS tournament_subscriptions (
                tournament_id TEXT, account TEXT, contact_hash TEXT, consent_at INTEGER, PRIMARY KEY(tournament_id,account));
            CREATE TABLE IF NOT EXISTS tournament_reminders (
                tournament_id TEXT, account TEXT, event_key TEXT, channel TEXT, attempts INTEGER, next_at INTEGER,
                delivered INTEGER, PRIMARY KEY(tournament_id,account,event_key,channel));
            INSERT INTO tournament_subscriptions VALUES('cup','ERASEDEMO','demo',0),('cup','OTHERDEMO','other',0);
            INSERT INTO tournament_reminders VALUES('cup','ERASEDEMO','start','mail',0,0,0);
            """, "tournaments.db");
        File.WriteAllText(Db("leader-stats.db.public-v1.json.gz"), "过期榜单昵称");
        using var cloud = new CloudReplayStore(Db("CloudReplays"), _ => true);
        cloud.Initialize();
        var replay = new
        {
            cloudSchema = CloudReplaySchemas.Document,
            meta = new { opponentName = "演练昵称" },
            snapshots = new[] { new { opponent = new { name = "演练昵称" }, logLine = Actor, turnCount = 8 } },
        };
        using (var file = File.Create(Db("CloudReplays/payload/demo.json.gz")))
        using (var zip = new GZipStream(file, CompressionLevel.Fastest)) JsonSerializer.Serialize(zip, replay);
        Sql("""
            INSERT INTO cloud_replays(replay_id,owner_account,participant_index,opponent_account,started_at_ms,
              completed_at_ms,my_name,opponent_name,my_leader,opponent_leader,winner_is_me,is_draw,game_over_reason,
              turn_count,match_kind,document_schema,runtime_artifact_id,runtime_manifest_hash,payload_path,size_bytes)
            VALUES('demo-0001','OtherDemo',0,'EraseDemo',1,2,'其他选手','演练昵称','L0','L1',0,0,'终局',8,'Ranked',
              'v1','runtime','hash','payload/demo.json.gz',10)
            """, "CloudReplays/cloud-replays.db");
        Sql("""
            INSERT INTO friendships SELECT 1,2,0;
            INSERT INTO shared_account_qq_bindings(account_key,qq,revision,updated_at,updated_by)
                VALUES('ERASEDEMO','12345678',1,0,'本人');
            INSERT INTO shared_international_accounts(account_key,scope,email_key)
                VALUES('ERASEDEMO','demo','demo@example.invalid');
            """);
    }

    [Fact]
    public void 改密使到期申请作废()
    {
        PrepareHistory();
        Assert.True(Send(Apply()).Result);
        Assert.True(_auth.ChangePassword(Actor, Password, "new-secret-123").Success);
        _clock.Now = _clock.Now.AddDays(2);
        Assert.Equal(0, _service.ProcessDueBeforeStartup());
        Assert.Equal("invalidated", Send(Status()).State);
        Assert.Equal(2L, Sql("SELECT count(*) FROM players"));
    }

    [Fact]
    public void 期满安全启动才执行且保留匿名对阵和对手回放()
    {
        PrepareHistory();
        var receipt = Send(Apply());
        Assert.Equal(86_400_000, receipt.DueAt - receipt.ServerNow);
        _clock.Now = _clock.Now.AddHours(24).AddMilliseconds(-1);
        Assert.Equal(0, _service.ProcessDueBeforeStartup());
        _clock.Now = _clock.Now.AddMilliseconds(1);
        using var restart = OpenService()!;
        Assert.Equal(1, restart.ProcessDueBeforeStartup());
        Assert.Equal(0, restart.ProcessDueBeforeStartup());
        Assert.Equal(receipt.Revision, Sql("SELECT revision FROM account_deletion_receipts"));
        Assert.False(File.Exists(Db("leader-stats.db.public-v1.json.gz")));
        Assert.Equal("OTHERDEMO", Sql("SELECT group_concat(account) FROM tournament_subscriptions", "tournaments.db"));
        Assert.Equal(0L, Sql("SELECT count(*) FROM tournament_reminders", "tournaments.db"));
        foreach (var table in new[] { "friendships", "shared_player_credentials", "shared_player_auth_sessions",
                     "shared_account_qq_bindings", "shared_international_accounts", "account_deletion_requests" })
            Assert.Equal(0L, Sql("SELECT count(*) FROM " + table));
        _auth.Initialize();
        Assert.Equal("OtherDemo", Sql("SELECT group_concat(account) FROM players"));
        Assert.Equal("OtherDemo", Sql("SELECT group_concat(account) FROM shared_accounts"));
        Assert.False(_auth.Authenticate(Actor, null, _token).Success);
        Assert.False(_auth.Authenticate(Actor, Password, null).Success);
        var anonymous = Sql("SELECT player0_key FROM match_results WHERE match_id='m1'", "leader-stats.db");
        Assert.NotEqual(anonymous, Sql("SELECT player1_key FROM match_results WHERE match_id='m2'", "leader-stats.db"));
        Assert.Equal(anonymous, Sql("SELECT player0_key FROM champion_match_results", "leader-stats.db"));
        foreach (var file in new[] { "ranked.db", "ranked-wild.db" })
        {
            Assert.Equal(anonymous, Sql("SELECT player0_key FROM ranked_matches", file));
            Assert.Equal(anonymous, Sql("SELECT account_key FROM rank_rating_events", file));
            Assert.Equal("other", Sql("SELECT player1_key FROM ranked_matches WHERE winner_index=0", file));
            Assert.Equal(0L, Sql("SELECT count(*) FROM rank_profiles", file));
        }
        var tournament = new TournamentStore(Db("tournaments.db")).Read("cup");
        Assert.Equal("已注销玩家", tournament.Entrants[0].Name);
        Assert.Equal(tournament.Entrants[0].Account, tournament.Champion);
        Assert.Equal(tournament.Champion, tournament.Rounds[0].Tables[0].Winner);
        Assert.Equal("OtherDemo", tournament.Rounds[0].Tables[0].Player1);
        Assert.DoesNotContain(Actor, JsonSerializer.Serialize(tournament));
        Assert.Empty(tournament.Entrants[0].DeckRaw);
        using var cloud = new CloudReplayStore(Db("CloudReplays"), _ => true);
        cloud.Initialize();
        var replay = cloud.Load("OtherDemo", "demo-0001");
        Assert.DoesNotContain(Actor, replay.Document.ToString());
        Assert.Equal("已注销玩家", replay.Document.GetProperty("meta").GetProperty("opponentName").GetString());
        Assert.Equal(8, replay.Document.GetProperty("snapshots")[0].GetProperty("turnCount").GetInt32());
        Assert.False(File.Exists(Db("CloudReplays/payload/demo.json.gz")));
    }

    [Fact]
    public void 恢复中或在赛时延期且中途故障跨库回滚()
    {
        PrepareHistory();
        var apply = Send(Apply());
        _clock.Now = _clock.Now.AddDays(1);
        Directory.CreateDirectory(Db("Persist"));
        File.WriteAllText(Db("Persist/unfinished.jsonl"), "{}");
        Assert.Equal(0, _service.ProcessDueBeforeStartup());
        File.Delete(Db("Persist/unfinished.jsonl"));
        Sql("UPDATE tournaments SET document=json_set(document,'$.status','swiss')", "tournaments.db");
        Assert.Equal(0, _service.ProcessDueBeforeStartup());
        Sql("UPDATE tournaments SET document=json_set(document,'$.status','completed')", "tournaments.db");
        Sql("CREATE TRIGGER injected BEFORE DELETE ON players BEGIN SELECT RAISE(ABORT,'故障注入'); END;");
        Assert.Equal(0, _service.ProcessDueBeforeStartup());
        Assert.Equal(apply.Revision, Send(Status()).Revision);
        Assert.Equal(1L, Sql("SELECT count(*) FROM rank_profiles", "ranked.db"));
        Assert.Equal(Actor, new TournamentStore(Db("tournaments.db")).Read("cup").Champion);
        Assert.Equal("payload/demo.json.gz", Sql("SELECT payload_path FROM cloud_replays", "CloudReplays/cloud-replays.db"));
        Sql("DROP TRIGGER injected");
        Assert.Equal(1, _service.ProcessDueBeforeStartup());
    }
}
