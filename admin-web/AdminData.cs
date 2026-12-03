using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using GrandUMI;
using GrandUMI.Game.Hex;
using GrandUMI.Persistence;
using Microsoft.AspNetCore.Identity;
using Microsoft.Data.Sqlite;

namespace GrandUmi.Admin;

internal record EventRow(string Id, string Name, string Owner, string Status, int Capacity, long StartsAt, int Entrants);
internal record Credentials(string Account, string Hash, long Revision);

internal sealed class AdminData : IDisposable
{
    internal bool Demo { get; }
    internal bool Production { get; }
    internal OperationsCenterStore Cases { get; }
    internal QqAccessStore Players { get; }
    private readonly string accountsPath;
    private readonly string? eventsPath;
    private readonly PasswordHasher<string> hasher = new();
    private static readonly HttpClient RuntimeClient = new(new HttpClientHandler { UseProxy = false, AllowAutoRedirect = false })
        { Timeout = TimeSpan.FromSeconds(4) };

    internal AdminData()
    {
        var mode = Environment.GetEnvironmentVariable("GRANDUMI_ADMIN_MODE");
        if (mode is not ("demo" or "connected")) throw new InvalidOperationException("请选择演练或业务库模式。");
        Demo = mode == "demo";
        Production = Environment.GetEnvironmentVariable("GRANDUMI_ADMIN_ENVIRONMENT") == "production";
        if (Production && Demo) throw new InvalidOperationException("正式服管理站禁止演练模式。");
        string operationsPath;
        if (Demo)
        {
            var directory = Environment.GetEnvironmentVariable("GRANDUMI_ADMIN_DEMO_DIR") ?? throw new InvalidOperationException("缺少演练目录。");
            Directory.CreateDirectory(directory);
            accountsPath = Path.Combine(directory, "demo-accounts.db");
            operationsPath = Path.Combine(directory, "demo-operations.db");
        }
        else
        {
            accountsPath = ExistingDatabase("GRANDUMI_ADMIN_ACCOUNTS_DB");
            operationsPath = ExistingDatabase("GRANDUMI_ADMIN_OPERATIONS_DB");
            if (Environment.GetEnvironmentVariable("GRANDUMI_ADMIN_TOURNAMENTS_DB") is not null)
                eventsPath = ExistingDatabase("GRANDUMI_ADMIN_TOURNAMENTS_DB");
        }
        var authority = Demo ? new SharedAccountDatabase(accountsPath) : SharedAccountDatabase.OpenReadOnly(accountsPath);
        Players = new QqAccessStore(authority, requiresWhitelist: false);
        Cases = new OperationsCenterStore(operationsPath);
        if (Demo)
        {
            authority.Initialize();
            SeedDemo();
        }
    }

    private static string ExistingDatabase(string name)
    {
        var path = Environment.GetEnvironmentVariable(name);
        if (string.IsNullOrWhiteSpace(path) || !Path.IsPathFullyQualified(path) || !File.Exists(path))
            throw new InvalidOperationException($"请通过 {name} 指定现有数据库的绝对路径。");
        return path;
    }

    private static SqliteConnection Open(string path, SqliteOpenMode mode = SqliteOpenMode.ReadOnly)
    {
        var db = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = path, Mode = mode }.ToString());
        db.Open();
        return db;
    }

    internal Credentials? CurrentIdentity(string account)
    {
        if (!AdministratorPolicy.IsAuthorized(account)) return null;
        using var db = Open(accountsPath);
        using var cmd = db.CreateCommand();
        cmd.CommandText = """
            SELECT a.account, c.password_hash, COALESCE(b.revision,0) FROM shared_accounts a
            JOIN shared_player_credentials c USING(account_key)
            LEFT JOIN shared_account_qq_bindings b USING(account_key) WHERE a.account_key=$account;
            """;
        cmd.Parameters.AddWithValue("$account", account.ToUpperInvariant());
        using var reader = cmd.ExecuteReader();
        if (!reader.Read()) return null;
        return new(reader.GetString(0), reader.GetString(1), reader.GetInt64(2));
    }

    internal Credentials? Verify(string account, string password)
    {
        var identity = CurrentIdentity(account);
        return identity is not null && password.Length is > 0 and <= 128 &&
            hasher.VerifyHashedPassword(identity.Account, identity.Hash, password) != PasswordVerificationResult.Failed ? identity : null;
    }

    internal static string Stamp(Credentials identity) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes($"{identity.Hash}/{identity.Revision}")));

    internal IReadOnlyList<EventRow> Events()
    {
        if (Demo) return [
            new("DEMO-WEEKLY", "港口周赛", "逐浪", "pending", 32, 0, 0),
            new("DEMO-CUP", "新世界练习杯", "橘子汽水", "swiss", 16, 0, 12)];
        if (eventsPath is null) return [];
        using var db = Open(eventsPath);
        using var cmd = db.CreateCommand();
        cmd.CommandText = """
            SELECT id, json_extract(document,'$.name'), json_extract(document,'$.owner'),
                json_extract(document,'$.status'), json_extract(document,'$.capacity'),
                json_extract(document,'$.startsAt'), COALESCE(json_array_length(document,'$.entrants'),0)
            FROM tournaments ORDER BY json_extract(document,'$.createdAt') DESC;
            """;
        using var reader = cmd.ExecuteReader();
        var result = new List<EventRow>();
        while (reader.Read()) result.Add(new(reader.GetString(0),reader.GetString(1),reader.GetString(2),
            reader.GetString(3),reader.GetInt32(4),reader.GetInt64(5),reader.GetInt32(6)));
        return result;
    }

    internal bool HasEvents => Demo || eventsPath is not null;

    // 入口就绪检查仅解析真实数据库表。即使是空库，也必须具备对应业务结构。
    internal bool CheckDatabases()
    {
        static void Check(string path, string sql)
        {
            using var db = Open(path);
            using var query = db.CreateCommand();
            query.CommandText = sql;
            using var reader = query.ExecuteReader();
        }
        Check(accountsPath, "SELECT account_key FROM shared_accounts LIMIT 0");
        Check(Cases.DatabasePath, "SELECT case_id FROM operations_cases LIMIT 0");
        if (eventsPath is not null) Check(eventsPath, "SELECT id FROM tournaments LIMIT 0");
        return !Production || eventsPath is not null;
    }

    internal HexCatalogConfiguration ActiveHex()
    {
        var file = Path.Combine(Path.GetDirectoryName(Cases.DatabasePath)!, "hex-catalog", "active.json");
        return !Demo && File.Exists(file) ? HexCatalogConfiguration.ReadActiveFile(file) : HexCatalogConfiguration.BuiltIn;
    }

    internal async Task<object> Runtime()
    {
        if (!Production) return new { available = false };
        var slot = (await File.ReadAllTextAsync("/var/lib/grandumi-ha/active-slot")).Trim();
        var port = slot switch { "a" => 8080, "b" => 8082, _ => throw new InvalidDataException("活动槽位无效。") };
        var root = $"http://127.0.0.1:{port}";
        var ready = await RuntimeClient.GetFromJsonAsync<JsonElement>(root + "/ready");
        var version = await RuntimeClient.GetFromJsonAsync<JsonElement>(root + "/version");
        if (version.GetProperty("nodeId").GetString() != "hk-production-" + slot)
            throw new InvalidDataException("响应节点与正式服活动槽位不符。");
        return new { available = true, slot, ready = ready.GetProperty("status"), rooms = ready.GetProperty("rooms"),
            connections = ready.GetProperty("connections"), maintenance = ready.GetProperty("maintenance"),
            ruleset = ready.GetProperty("activeRuleset"), commit = version.GetProperty("commit") };
    }

    internal Dictionary<string,int> CaseCounts()
    {
        using var db = Open(Cases.DatabasePath);
        using var cmd = db.CreateCommand();
        cmd.CommandText = "SELECT status, COUNT(*) FROM operations_cases GROUP BY status";
        using var reader = cmd.ExecuteReader();
        var counts = new Dictionary<string,int>();
        while (reader.Read()) counts.Add(reader.GetString(0), reader.GetInt32(1));
        return counts;
    }

    private void SeedDemo()
    {
        using var db = Open(accountsPath, SqliteOpenMode.ReadWrite);
        using var tx = db.BeginTransaction();
        foreach (var (account, name) in new[] { ("sail_021","海风"), ("sail_078","海风"), ("port_017","逐浪"), ("mikan_05","橘子汽水") })
        {
            using var cmd = db.CreateCommand();
            cmd.Transaction = tx;
            cmd.CommandText = """
                INSERT OR IGNORE INTO shared_accounts(account_key,account,display_name,created_at,updated_at,last_login_at)
                VALUES($key,$account,$display,$now,$now,$now);
                """;
            cmd.Parameters.AddWithValue("$key", account.ToUpperInvariant());
            cmd.Parameters.AddWithValue("$account", account);
            cmd.Parameters.AddWithValue("$display", name);
            cmd.Parameters.AddWithValue("$now", DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
            cmd.ExecuteNonQuery();
        }
        using (var sample = db.CreateCommand())
        {
            sample.Transaction = tx;
            sample.CommandText = """
                INSERT OR IGNORE INTO shared_account_qq_bindings(account_key,qq,revision,bound_at,updated_at,updated_by)
                VALUES('SAIL_021','10000001',1,unixepoch()*1000,unixepoch()*1000,'演练管理员');
                """;
            sample.ExecuteNonQuery();
        }
        tx.Commit();
        foreach (var (source, title, note, subject, priority) in new[] {
            ("player_report","对局聊天举报","玩家反馈对手在对局频道使用攻击性言语，请核对本桌聊天时间线。","sail_021","high"),
            ("bug_report","结算页显示异常","对局结束后，结算页显示的轮次与赛事列表不同。","port_017","normal"),
            ("player_report","观战发言复核","请核对观战频道中可能影响对局决策的发言。","sail_078","normal"),
            ("qq_event","群反馈缺少回放编号","反馈已收录，等待补充对应回放。","mikan_05","low") })
        {
            Cases.CreateCase(new(source, "演练", title, note, "演练玩家", subject, null,
                null, null, "admin-demo-" + subject, "admin-demo-" + subject, Priority: priority));
        }
        var review = Cases.CreateCase(new("bug_report", "演练", "房间状态显示延迟",
            "已取得复现时的房间编号，正在核对状态变更记录。", "演练玩家", "port_017", null,
            "DEMO-042", null, "admin-demo-review", "admin-demo-review"));
        Cases.TransitionCase("值班运营", "admin_site", review, "triaged", "值班运营", null, "已收录房间编号。", "admin-demo-review-1");
        Cases.TransitionCase("值班运营", "admin_site", review, "investigating", "值班运营", null, "开始核对房间状态时间线。", "admin-demo-review-2");
    }

    public void Dispose() => Cases.Dispose();
}
